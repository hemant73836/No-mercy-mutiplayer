import json
import math
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
SHARED_DIR = BASE_DIR / "shared"

with open(SHARED_DIR / "map_spec.json", "r", encoding="utf-8") as f:
    MAP_SPEC = json.load(f)

with open(SHARED_DIR / "weapons.json", "r", encoding="utf-8") as f:
    WEAPON_SPEC = json.load(f)

WEAPONS = WEAPON_SPEC["weapons"]
PLAYER_CFG = WEAPON_SPEC["player"]
COLLIDERS = MAP_SPEC["colliders"]
RAMPS = MAP_SPEC["ramps"]
BOUNDS = MAP_SPEC["bounds"]
SPAWNS = MAP_SPEC["spawns"]


def ray_aabb(ox: float, oy: float, oz: float, dx: float, dy: float, dz: float, bmin, bmax, max_dist: float) -> float | None:
    """Slab method ray-AABB intersection. Returns hit distance t in [0, max_dist] or None."""
    tmin = 0.0
    tmax = max_dist

    for o, d, mn, mx in ((ox, dx, bmin[0], bmax[0]), (oy, dy, bmin[1], bmax[1]), (oz, dz, bmin[2], bmax[2])):
        if abs(d) < 1e-8:
            if o < mn or o > mx:
                return None
        else:
            inv = 1.0 / d
            t1 = (mn - o) * inv
            t2 = (mx - o) * inv
            if t1 > t2:
                t1, t2 = t2, t1
            if t1 > tmin:
                tmin = t1
            if t2 < tmax:
                tmax = t2
            if tmin > tmax:
                return None
    return tmin if tmin >= 0.0 else None


def ray_map_distance(ox: float, oy: float, oz: float, dx: float, dy: float, dz: float, max_dist: float) -> float:
    """Returns closest distance to any solid map collider or floor within max_dist."""
    closest = max_dist
    if dy < -1e-6 and oy > 0.0:
        t_floor = -oy / dy
        if 0.0 <= t_floor < closest:
            closest = t_floor

    for c in COLLIDERS:
        t = ray_aabb(ox, oy, oz, dx, dy, dz, c["min"], c["max"], closest)
        if t is not None and t < closest:
            closest = t

    # Approximate ramp solid wedge with AABB check on sloped surface
    for r in RAMPS:
        t = ray_aabb(
            ox, oy, oz, dx, dy, dz,
            (r["minX"], 0.0, r["minZ"]),
            (r["maxX"], max(r["yStart"], r["yEnd"]), r["maxZ"]),
            closest,
        )
        if t is not None and t < closest:
            # Verify point actually hits below ramp surface
            hx = ox + dx * t
            hy = oy + dy * t
            hz = oz + dz * t
            ramp_y = ramp_height_at(r, hx, hz)
            if hy <= ramp_y + 0.08:
                closest = t
    return closest


def ramp_height_at(r: dict, x: float, z: float) -> float:
    if r["axis"] == "z":
        span = r["maxZ"] - r["minZ"]
        frac = max(0.0, min(1.0, (z - r["minZ"]) / span))
    else:
        span = r["maxX"] - r["minX"]
        frac = max(0.0, min(1.0, (x - r["minX"]) / span))
    return r["yStart"] + (r["yEnd"] - r["yStart"]) * frac


def ray_sphere(ox: float, oy: float, oz: float, dx: float, dy: float, dz: float, cx: float, cy: float, cz: float, radius: float, max_dist: float) -> float | None:
    fx = ox - cx
    fy = oy - cy
    fz = oz - cz
    b = fx * dx + fy * dy + fz * dz
    c = fx * fx + fy * fy + fz * fz - radius * radius
    disc = b * b - c
    if disc < 0.0:
        return None
    sqrt_d = math.sqrt(disc)
    t = -b - sqrt_d
    if t < 0.0:
        t = -b + sqrt_d
    if 0.0 <= t <= max_dist:
        return t
    return None


def ray_player_hit(
    ox: float,
    oy: float,
    oz: float,
    dx: float,
    dy: float,
    dz: float,
    px: float,
    py: float,
    pz: float,
    sliding: bool,
    max_dist: float,
) -> tuple[float, bool] | None:
    """
    Tests ray against player's head sphere and body AABB.
    Returns (distance, is_headshot) or None.
    """
    total_h = PLAYER_CFG["slideHeight"] if sliding else PLAYER_CFG["height"]
    # Head sphere at top of player
    head_r = 0.25
    head_y = py + total_h - 0.21
    t_head = ray_sphere(ox, oy, oz, dx, dy, dz, px, head_y, pz, head_r, max_dist)

    # Torso + legs AABB (slightly generous for fair high-ping feel)
    body_r = 0.38
    body_top = py + total_h - 0.34
    t_body = ray_aabb(
        ox, oy, oz, dx, dy, dz,
        (px - body_r, py, pz - body_r),
        (px + body_r, body_top, pz + body_r),
        max_dist,
    )

    if t_head is not None and (t_body is None or t_head <= t_body + 0.05):
        return (t_head, True)
    if t_body is not None:
        return (t_body, False)
    return None


def clamp_position(x: float, y: float, z: float) -> tuple[float, float, float]:
    r = PLAYER_CFG["radius"]
    x = max(BOUNDS["minX"] + r, min(BOUNDS["maxX"] - r, x))
    z = max(BOUNDS["minZ"] + r, min(BOUNDS["maxZ"] - r, z))
    y = max(0.0, min(14.0, y))
    return x, y, z


def resolve_bot_move(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Resolves XZ circle-vs-AABB collisions for server-side bots."""
    r = PLAYER_CFG["radius"]
    h = PLAYER_CFG["height"]
    x, y, z = clamp_position(x, y, z)
    for _ in range(2):
        for c in COLLIDERS:
            mnX, mnY, mnZ = c["min"]
            mxX, mxY, mxZ = c["max"]
            if y + h <= mnY + 0.02 or y >= mxY - 0.02:
                continue
            cx = max(mnX, min(mxX, x))
            cz = max(mnZ, min(mxZ, z))
            dx = x - cx
            dz = z - cz
            dist_sq = dx * dx + dz * dz
            if dist_sq < r * r:
                if dist_sq > 1e-8:
                    dist = math.sqrt(dist_sq)
                    push = r - dist
                    x += (dx / dist) * push
                    z += (dz / dist) * push
                else:
                    left = x - mnX
                    right = mxX - x
                    back = z - mnZ
                    front = mxZ - z
                    m = min(left, right, back, front)
                    if m == left:
                        x = mnX - r
                    elif m == right:
                        x = mxX + r
                    elif m == back:
                        z = mnZ - r
                    else:
                        z = mxZ + r
    return x, y, z
