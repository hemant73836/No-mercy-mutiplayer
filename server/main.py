import json
import os
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .physics import MAP_SPEC, WEAPON_SPEC
from .room_manager import PlayerState, RoomManager

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"

manager = RoomManager()


@asynccontextmanager
async def lifespan(app: FastAPI):
    for room in manager.rooms.values():
        room.start_loop()
    yield
    for room in manager.rooms.values():
        room.stop_loop()


app = FastAPI(title="DEADSHOT ARENA", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class CreateRoomReq(BaseModel):
    mode: str = "ffa"
    difficulty: str = "medium"
    teamA: int = 6
    teamB: int = 6
    code: str | None = None
    wait: bool = True


@app.get("/")
async def index():
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/healthz")
async def healthz():
    return {"status": "ok"}


@app.get("/api/config")
async def get_config():
    return {
        "map": MAP_SPEC,
        "weapons": WEAPON_SPEC["weapons"],
        "player": WEAPON_SPEC["player"],
    }


@app.get("/api/rooms")
async def list_rooms():
    return {"rooms": manager.list_rooms()}


@app.post("/api/rooms")
async def create_room(req: CreateRoomReq):
    mode = req.mode.lower()
    if mode == "online":
        mode = "ffa"
    if mode not in ("ffa", "tdm", "bots"):
        raise HTTPException(status_code=400, detail="Invalid mode")
    difficulty = req.difficulty.lower()
    if difficulty not in ("easy", "medium", "hard"):
        difficulty = "medium"
    team_a = max(1, min(12 if mode == "ffa" else 6, req.teamA))
    team_b = max(1, min(6, req.teamB))
    if req.code:
        existing = manager.get_room(req.code)
        if existing:
            return {"code": existing.code, "mode": existing.mode, "format": existing.format_label}
    wait_for_players = bool(req.wait and mode != "bots")
    room = manager.create_room(
        code=req.code,
        mode=mode,
        team_a=team_a,
        team_b=team_b,
        difficulty=difficulty,
        wait_for_players=wait_for_players,
    )
    return {"code": room.code, "mode": room.mode, "difficulty": room.difficulty, "format": room.format_label}


@app.websocket("/ws/{room_code}")
async def ws_endpoint(
    ws: WebSocket,
    room_code: str,
    name: str = Query(default="Player"),
    team: str = Query(default="auto"),
    tag: str = Query(default=""),
):
    room = manager.get_room(room_code)
    if not room:
        await ws.accept()
        await ws.send_json({"type": "error", "msg": "Room not found"})
        await ws.close(code=4004)
        return

    if room.mode == "bots" and room.human_count >= 1:
        await ws.accept()
        await ws.send_json({"type": "error", "msg": "Offline room"})
        await ws.close(code=4003)
        return

    assigned_team = room.can_join_team(team)
    if assigned_team is None:
        await ws.accept()
        await ws.send_json({"type": "error", "msg": "Room full"})
        await ws.close(code=4003)
        return

    await ws.accept()
    room.start_loop()

    clean_name = "".join(c for c in name.strip() if c.isalnum() or c in "_- ")[:14] or "Player"
    clean_tag = "".join(c for c in tag.strip().upper() if c.isalnum())[:5]
    pid = uuid.uuid4().hex[:8]
    player = PlayerState(
        id=pid,
        name=clean_name,
        ws=ws,
        team=assigned_team,
        tag=clean_tag,
    )
    room.players[pid] = player
    if room.host_id is None:
        room.host_id = pid
    if room.mode in ("bots", "tdm"):
        await room.rebalance_bots()

    await ws.send_json({
        "type": "welcome",
        "id": pid,
        "room": room.code,
        "mode": room.mode,
        "difficulty": room.difficulty,
        "teamA": room.team_a,
        "teamB": room.team_b,
        "team": assigned_team,
        "maxPlayers": room.max_players,
        "scoreLimit": room.score_limit,
        "started": room.started,
        "hostId": room.host_id,
        "players": room.lobby_roster(),
    })
    if not room.started:
        await room.broadcast_lobby()

    try:
        while True:
            raw = await ws.receive_text()
            data = json.loads(raw)
            await room.handle_message(pid, data)
    except WebSocketDisconnect:
        await room.remove_player(pid)
    except Exception:
        await room.remove_player(pid)


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("server.main:app", host="0.0.0.0", port=port, workers=1, proxy_headers=True, forwarded_allow_ips="*")
