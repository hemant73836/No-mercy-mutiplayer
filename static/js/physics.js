export function rampHeightAt(r, x, z) {
  if (r.axis === 'z') {
    const span = r.maxZ - r.minZ;
    const frac = Math.max(0, Math.min(1, (z - r.minZ) / span));
    return r.yStart + (r.yEnd - r.yStart) * frac;
  }
  const span = r.maxX - r.minX;
  const frac = Math.max(0, Math.min(1, (x - r.minX) / span));
  return r.yStart + (r.yEnd - r.yStart) * frac;
}

export function getGroundHeight(mapSpec, x, y, z, radius) {
  let ground = 0;

  // Check ramps
  for (const r of mapSpec.ramps) {
    if (x + radius > r.minX && x - radius < r.maxX && z + radius > r.minZ && z - radius < r.maxZ) {
      const ry = rampHeightAt(r, x, z);
      if (ry <= y + 0.65 && ry > ground) {
        ground = ry;
      }
    }
  }

  // Check colliders top surfaces (for standing on crates/catwalk)
  for (const c of mapSpec.colliders) {
    const [mnX, mnY, mnZ] = c.min;
    const [mxX, mxY, mxZ] = c.max;
    if (x + radius * 0.75 > mnX && x - radius * 0.75 < mxX && z + radius * 0.75 > mnZ && z - radius * 0.75 < mxZ) {
      if (mxY <= y + 0.55 && mxY > ground) {
        ground = mxY;
      }
    }
  }
  return ground;
}

export function resolveCollisions(mapSpec, pos, radius, height) {
  // Clamp world bounds
  const b = mapSpec.bounds;
  pos.x = Math.max(b.minX + radius, Math.min(b.maxX - radius, pos.x));
  pos.z = Math.max(b.minZ + radius, Math.min(b.maxZ - radius, pos.z));

  for (let pass = 0; pass < 2; pass++) {
    for (const c of mapSpec.colliders) {
      const [mnX, mnY, mnZ] = c.min;
      const [mxX, mxY, mxZ] = c.max;

      // Vertical overlap check
      if (pos.y + height <= mnY + 0.02 || pos.y >= mxY - 0.02) {
        continue;
      }

      // Closest point on XZ AABB to player circle center
      const cx = Math.max(mnX, Math.min(mxX, pos.x));
      const cz = Math.max(mnZ, Math.min(mxZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        // Step-up onto low ledges/catwalk lip when actually overlapping in XZ
        if (mxY - pos.y <= 0.36 && pos.y >= mnY) {
          pos.y = mxY;
          continue;
        }
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          // Inside AABB: push out along nearest face
          const left = pos.x - mnX;
          const right = mxX - pos.x;
          const back = pos.z - mnZ;
          const front = mxZ - pos.z;
          const m = Math.min(left, right, back, front);
          if (m === left) pos.x = mnX - radius;
          else if (m === right) pos.x = mxX + radius;
          else if (m === back) pos.z = mnZ - radius;
          else pos.z = mxZ + radius;
        }
      }
    }
  }
}

export function rayMapDistanceClient(mapSpec, ox, oy, oz, dx, dy, dz, maxDist) {
  let closest = maxDist;
  if (dy < -1e-6 && oy > 0) {
    const tf = -oy / dy;
    if (tf >= 0 && tf < closest) closest = tf;
  }
  for (const c of mapSpec.colliders) {
    const t = rayAabb(ox, oy, oz, dx, dy, dz, c.min, c.max, closest);
    if (t !== null && t < closest) closest = t;
  }
  return closest;
}

function rayAabb(ox, oy, oz, dx, dy, dz, bmin, bmax, maxDist) {
  let tmin = 0;
  let tmax = maxDist;
  const orig = [ox, oy, oz];
  const dir = [dx, dy, dz];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-8) {
      if (orig[i] < bmin[i] || orig[i] > bmax[i]) return null;
    } else {
      const inv = 1 / dir[i];
      let t1 = (bmin[i] - orig[i]) * inv;
      let t2 = (bmax[i] - orig[i]) * inv;
      if (t1 > t2) [t1, t2] = [t2, t1];
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  return tmin >= 0 ? tmin : null;
}
