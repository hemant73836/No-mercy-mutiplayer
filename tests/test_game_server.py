import asyncio
import json
import subprocess
import sys
import time
import urllib.request

import pytest
import websockets

PORT = 8766
BASE_HTTP = f"http://127.0.0.1:{PORT}"
BASE_WS = f"ws://127.0.0.1:{PORT}"


@pytest.fixture(scope="module", autouse=True)
def live_server():
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "server.main:app", "--host", "127.0.0.1", "--port", str(PORT), "--log-level", "warning"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    deadline = time.time() + 10
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{BASE_HTTP}/api/rooms", timeout=1) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.15)
    else:
        proc.kill()
        raise RuntimeError("Server failed to start")

    yield proc
    proc.terminate()
    proc.wait(timeout=5)


def http_get(path):
    with urllib.request.urlopen(f"{BASE_HTTP}{path}", timeout=3) as r:
        return json.loads(r.read().decode())


def http_post(path, payload):
    req = urllib.request.Request(
        f"{BASE_HTTP}{path}",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=3) as r:
        return json.loads(r.read().decode())


async def recv_until(ws, msg_type, timeout=3.5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        raw = await asyncio.wait_for(ws.recv(), timeout=max(0.1, deadline - time.monotonic()))
        msg = json.loads(raw)
        if msg.get("type") == msg_type:
            return msg
    raise TimeoutError(f"Did not receive {msg_type}")


async def move_to(ws, sx, sy, sz, tx, ty, tz, yaw=0.0):
    """Move in realistic <10m hops so server anti-teleport accepts any map traversal."""
    steps = max(1, int(((tx - sx) ** 2 + (tz - sz) ** 2) ** 0.5 / 8.0) + 1)
    for i in range(1, steps + 1):
        f = i / steps
        await ws.send(json.dumps({
            "type": "state",
            "x": sx + (tx - sx) * f,
            "y": sy + (ty - sy) * f,
            "z": sz + (tz - sz) * f,
            "yw": yaw,
            "pt": 0.0,
        }))
        await asyncio.sleep(0.03)


def test_config_and_room_formats():
    cfg = http_get("/api/config")
    w = cfg["weapons"]
    assert set(w.keys()) == {"sniper", "ar", "shotgun", "smg"}
    assert w["sniper"]["hasScope"] is True and w["sniper"]["hasRedDot"] is False
    assert w["ar"]["hasRedDot"] is True and w["smg"]["hasRedDot"] is True
    assert w["shotgun"]["hasRedDot"] is False and w["shotgun"]["hasScope"] is False
    # Weapon balance checks
    assert w["smg"]["fireInterval"] < w["ar"]["fireInterval"]
    assert w["smg"]["damageBody"] < w["ar"]["damageBody"]
    assert w["sniper"]["damageHead"] >= 100
    assert 50 <= w["sniper"]["damageBody"] < 100  # 2 body shots to kill

    for a, b in [(1, 1), (1, 2), (2, 2), (2, 3), (3, 3), (4, 4), (5, 5), (6, 6)]:
        r = http_post("/api/rooms", {"mode": "tdm", "teamA": a, "teamB": b, "wait": False})
        assert r["format"] == "ONLINE"

    ffa = http_post("/api/rooms", {"mode": "online", "teamA": 6, "teamB": 6, "wait": False})
    assert ffa["format"] == "ONLINE"

    for diff in ("easy", "medium", "hard"):
        b = http_post("/api/rooms", {"mode": "bots", "difficulty": diff})
        assert b["mode"] == "bots"
        assert b["difficulty"] == diff
        assert b["format"] == f"OFFLINE · {diff.upper()}"

    # Offline bot rooms must NOT be listed in online /api/rooms
    listed = http_get("/api/rooms")["rooms"]
    assert all(rm["mode"] != "bots" for rm in listed)


def test_online_waiting_room_code_solo_and_multiplayer_start():
    async def run():
        # 1. Solo start: host creates online room, gets code, starts immediately with 1 player
        room_solo = http_post("/api/rooms", {"mode": "online", "wait": True})["code"]
        async with websockets.connect(f"{BASE_WS}/ws/{room_solo}?name=SoloHost&tag=ACE") as ws_solo:
            w = await recv_until(ws_solo, "welcome")
            assert w["started"] is False
            assert w["hostId"] == w["id"]
            assert len(w["players"]) == 1
            await ws_solo.send(json.dumps({"type": "start_match"}))
            st = await recv_until(ws_solo, "match_started")
            assert st["type"] == "match_started"
            await ws_solo.send(json.dumps({"type": "select_weapon", "weapon": "ar"}))
            sp = await recv_until(ws_solo, "spawned")
            assert sp["weapon"] == "ar"

        # 2. Multiplayer join by code: host waits while friend joins via code, then starts match
        room_mp = http_post("/api/rooms", {"mode": "online", "wait": True})["code"]
        async with websockets.connect(f"{BASE_WS}/ws/{room_mp}?name=HostP1") as p1:
            w1 = await recv_until(p1, "welcome")
            assert w1["started"] is False
            async with websockets.connect(f"{BASE_WS}/ws/{room_mp}?name=FriendP2") as p2:
                w2 = await recv_until(p2, "welcome")
                assert w2["started"] is False
                lobby = await recv_until(p1, "room_lobby")
                if len(lobby["players"]) < 2:
                    lobby = await recv_until(p1, "room_lobby")
                assert len(lobby["players"]) == 2
                await p1.send(json.dumps({"type": "start_match"}))
                await recv_until(p1, "match_started")
                await recv_until(p2, "match_started")

    asyncio.run(run())


def test_offline_bots_private_and_40_score_limit():
    async def run():
        room = http_post("/api/rooms", {"mode": "bots", "difficulty": "hard"})["code"]
        async with websockets.connect(f"{BASE_WS}/ws/{room}?name=Human1&tag=ACE") as ws1:
            w = await recv_until(ws1, "welcome")
            assert w["mode"] == "bots"
            assert w["difficulty"] == "hard"
            assert w["scoreLimit"] == 40
            assert w["started"] is True

            await ws1.send(json.dumps({"type": "select_weapon", "weapon": "ar"}))
            await recv_until(ws1, "spawned")

            # 1 human + 5 bots = 6 total, with 3 distinct bot skin types and human tag
            snap1 = await recv_until(ws1, "snap")
            assert len(snap1["pl"]) == 6
            human1 = next(p for p in snap1["pl"] if p["n"] == "Human1")
            assert human1["tg"] == "ACE"
            bots1 = {p["id"]: (p["x"], p["z"]) for p in snap1["pl"] if p["id"].startswith("bot_")}
            bot_skins = {p["sk"] for p in snap1["pl"] if p["id"].startswith("bot_")}
            assert len(bots1) == 5
            assert len(bot_skins) == 3  # recon, heavy, ghost

            # 2nd human cannot join an Offline room
            async with websockets.connect(f"{BASE_WS}/ws/{room}?name=Intruder") as ws2:
                err = await recv_until(ws2, "error")
                assert "offline" in err["msg"].lower()

            await asyncio.sleep(0.6)
            snap2 = await recv_until(ws1, "snap")
            bots2 = {p["id"]: (p["x"], p["z"]) for p in snap2["pl"] if p["id"].startswith("bot_")}
            assert len(bots2) == 5
            moved = any(bots1.get(bid) != bots2.get(bid) for bid in bots2)
            assert moved is True

    asyncio.run(run())


def test_tdm_min_two_per_side_and_crouch_sync():
    async def run():
        room = http_post("/api/rooms", {"mode": "tdm", "teamA": 6, "teamB": 6, "wait": False})["code"]
        async with websockets.connect(f"{BASE_WS}/ws/{room}?name=SoloBlue&team=blue") as ws1:
            w = await recv_until(ws1, "welcome")
            assert w["team"] == "blue"
            await ws1.send(json.dumps({"type": "select_weapon", "weapon": "ar"}))
            sp = await recv_until(ws1, "spawned")

            # Send crouch state cr=1
            await ws1.send(json.dumps({"type": "state", "x": sp["x"], "y": sp["y"], "z": sp["z"], "yw": 0, "pt": 0, "cr": 1}))
            await asyncio.sleep(0.1)
            snap = await recv_until(ws1, "snap")
            blue_players = [p for p in snap["pl"] if p["tm"] == "blue"]
            red_players = [p for p in snap["pl"] if p["tm"] == "red"]
            assert len(blue_players) >= 2
            assert len(red_players) >= 2
            me = next(p for p in snap["pl"] if p["n"] == "SoloBlue")
            assert me["cr"] == 1

    asyncio.run(run())


def test_asymmetric_1v2_tdm_weapons_and_reselect():
    async def run():
        room = http_post("/api/rooms", {"mode": "tdm", "teamA": 1, "teamB": 2, "wait": False})["code"]
        async with (
            websockets.connect(f"{BASE_WS}/ws/{room}?name=Blue1&team=blue") as b1,
            websockets.connect(f"{BASE_WS}/ws/{room}?name=Red1&team=red") as r1,
            websockets.connect(f"{BASE_WS}/ws/{room}?name=Red2&team=red") as r2,
            websockets.connect(f"{BASE_WS}/ws/{room}?name=Extra&team=blue") as ex,
        ):
            wb1 = await recv_until(b1, "welcome")
            wr1 = await recv_until(r1, "welcome")
            wr2 = await recv_until(r2, "welcome")
            assert wb1["team"] == "blue"
            assert wr1["team"] == "red"
            assert wr2["team"] == "red"
            wex = await recv_until(ex, "error")
            assert "full" in wex["msg"].lower()

            # Spawn with Sniper, AR, SMG
            await b1.send(json.dumps({"type": "select_weapon", "weapon": "sniper"}))
            await r1.send(json.dumps({"type": "select_weapon", "weapon": "ar"}))
            await r2.send(json.dumps({"type": "select_weapon", "weapon": "smg"}))
            sb1 = await recv_until(b1, "spawned")
            sr1 = await recv_until(r1, "spawned")
            sr2 = await recv_until(r2, "spawned")
            assert sb1["ammo"] == 3 and sr1["ammo"] == 30 and sr2["ammo"] == 40

            await asyncio.sleep(1.3)

            # Move Blue1 to (3, 0, -4) and Red1 to (3, 0, 4), Red2 to (5, 0, 4) — clear open courtyard lane!
            await asyncio.gather(
                move_to(b1, sb1["x"], sb1["y"], sb1["z"], 3.0, 0.0, -4.0, 3.14),
                move_to(r1, sr1["x"], sr1["y"], sr1["z"], 3.0, 0.0, 4.0, 0.0),
                move_to(r2, sr2["x"], sr2["y"], sr2["z"], 5.0, 0.0, 4.0, 0.0),
            )
            await asyncio.sleep(0.08)

            # Friendly fire check: Red1 shoots Red2 -> ammo decreases, Red2 stays 100 HP
            await r1.send(json.dumps({"type": "shoot", "ox": 3.0, "oy": 1.58, "oz": 4.0, "rays": [[1.0, 0.0, 0.0]]}))
            ammo_r1 = await recv_until(r1, "ammo")
            assert ammo_r1["ammo"] == 29

            # Blue1 snipes Red1 in the head (150 dmg -> instant kill!)
            await b1.send(json.dumps({"type": "shoot", "ox": 3.0, "oy": 1.57, "oz": -4.0, "rays": [[0.0, 0.0, 1.0]]}))
            hit = await recv_until(b1, "hit")
            assert hit["hs"] is True and hit["kill"] is True
            kill_ev = await recv_until(r1, "kill")
            assert kill_ev["killer"] == "Blue1" and kill_ev["victim"] == "Red1"

            # Verify TDM score incremented for Blue
            snap = await recv_until(b1, "snap")
            assert snap["sc"]["blue"] == 1

            # Verify Red1 can reselect Shotgun after respawn delay (2.0s) and fire 8 pellets
            await asyncio.sleep(2.1)
            await r1.send(json.dumps({"type": "select_weapon", "weapon": "shotgun"}))
            sp_new = await recv_until(r1, "spawned")
            assert sp_new["weapon"] == "shotgun"
            assert sp_new["ammo"] == 2

            await asyncio.sleep(1.3)
            await move_to(r1, sp_new["x"], sp_new["y"], sp_new["z"], 3.0, 0.0, 1.0, 0.0)
            await asyncio.sleep(0.08)
            pellets = [[0.0, 0.0, -1.0] for _ in range(8)]
            await r1.send(json.dumps({"type": "shoot", "ox": 3.0, "oy": 1.2, "oz": 1.0, "rays": pellets}))
            hit_sg = await recv_until(r1, "hit")
            assert hit_sg["kill"] is True

    asyncio.run(run())


def test_wall_occlusion_and_6_player_ffa_and_lag_comp():
    async def run():
        room = http_post("/api/rooms", {"mode": "ffa", "teamA": 6, "teamB": 6, "wait": False})["code"]
        clients = []
        spawns = []
        for i in range(6):
            ws = await websockets.connect(f"{BASE_WS}/ws/{room}?name=P{i}")
            await recv_until(ws, "welcome")
            clients.append(ws)

        try:
            weapons = ["sniper", "ar", "shotgun", "smg", "ar", "sniper"]
            for ws, wid in zip(clients, weapons):
                await ws.send(json.dumps({"type": "select_weapon", "weapon": wid}))
                sp = await recv_until(ws, "spawned")
                assert sp["weapon"] == wid
                spawns.append(sp)

            await asyncio.sleep(1.3)

            # Wall occlusion: P0 at (-4, 0, 0) shoots +X toward P1 at (4, 0, 0), blocked by mid_cover_c1
            await asyncio.gather(
                move_to(clients[0], spawns[0]["x"], spawns[0]["y"], spawns[0]["z"], -4.0, 0.0, 0.0, -1.57),
                move_to(clients[1], spawns[1]["x"], spawns[1]["y"], spawns[1]["z"], 4.0, 0.0, 0.0, 1.57),
            )
            await asyncio.sleep(0.08)

            await clients[0].send(json.dumps({"type": "shoot", "ox": -4.0, "oy": 1.0, "oz": 0.0, "rays": [[1.0, 0.0, 0.0]]}))
            await recv_until(clients[0], "ammo")

            snap = await recv_until(clients[1], "snap")
            p1_state = next(p for p in snap["pl"] if p["n"] == "P1")
            assert p1_state["hp"] == 100

            # Lag compensation: P3 (SMG, 240ms RTT) shoots P2 in open west canyon lane
            await clients[3].send(json.dumps({"type": "rtt", "ms": 240}))
            await asyncio.gather(
                move_to(clients[3], spawns[3]["x"], spawns[3]["y"], spawns[3]["z"], -11.0, 0.0, -12.0, 3.14),
                move_to(clients[2], spawns[2]["x"], spawns[2]["y"], spawns[2]["z"], -11.0, 0.0, -5.0, 0.0),
            )
            # Keep P2 stationary for two 50ms ticks so rewind history has -11.0 at T-160ms
            await asyncio.sleep(0.06)
            await clients[2].send(json.dumps({"type": "state", "x": -11.0, "y": 0.0, "z": -5.0, "yw": 0.0, "pt": 0.0}))
            await asyncio.sleep(0.06)
            await clients[2].send(json.dumps({"type": "state", "x": -11.0, "y": 0.0, "z": -5.0, "yw": 0.0, "pt": 0.0}))
            await asyncio.sleep(0.04)

            # Now P2 dashes sideways to x=-8.5, while P3 shoots at x=-11.0 (where P2 was on P3's 240ms screen!)
            await clients[2].send(json.dumps({"type": "state", "x": -8.5, "y": 0.0, "z": -5.0, "yw": 0.0, "pt": 0.0}))
            await asyncio.sleep(0.03)
            await clients[3].send(json.dumps({"type": "shoot", "ox": -11.0, "oy": 1.2, "oz": -12.0, "rays": [[0.0, 0.0, 1.0]]}))
            hit = await recv_until(clients[3], "hit")
            assert hit is not None
        finally:
            for ws in clients:
                await ws.close()

    asyncio.run(run())
