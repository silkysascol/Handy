import type { AABB } from "./collision.js";
import { panelBox, panelInstances } from "./collision.js";
import { pointPosition } from "./electrical.js";
import { COUNTERTOPS } from "./generators/cabinet.js";
import { blockBox, doorHinge, doorSwing, roomArea, effectiveOpenings, itemModel, itemTransform, wallLength, WALL_NAMES, type Opening, type Room, type WallSide, type World } from "./world.js";

/**
 * Exporta el mundo a glTF 2.0 (un solo archivo .gltf con el buffer embebido) para abrirlo en Blender,
 * three.js, Unity, Godot, etc. Unidades en metros, Y arriba. Cada muro, piso y pieza de mueble es un
 * nodo con nombre legible, y las medidas en mm van en `extras`.
 */

type Vec3 = [number, number, number];
interface GltfNode { name: string; mesh?: number; translation?: Vec3; rotation?: [number, number, number, number]; scale?: Vec3; children?: number[]; extras?: Record<string, unknown> }

const PALETTE: Record<string, [number, number, number]> = {
  wall: [0.86, 0.85, 0.82],
  floor: [0.55, 0.53, 0.5],
  white: [0.93, 0.92, 0.89],
  hdf: [0.88, 0.87, 0.84],
  wood: [0.72, 0.54, 0.35],
  metal: [0.62, 0.64, 0.66],
  postformado: [0.84, 0.78, 0.66],
  granito: [0.27, 0.27, 0.29],
  cuarzo: [0.91, 0.9, 0.87],
};
/** Nombre del material en Blender: el de siempre (su clave) o, en los mesones por metro, el suyo. */
const MATERIAL_NAME: Record<string, string> = { postformado: COUNTERTOPS.postformado.name, granito: COUNTERTOPS.granito.name, cuarzo: COUNTERTOPS.cuarzo.name };

/**
 * Tablero acostado con huecos rectangulares (los calados), centrado en el origen, en metros: arriba y abajo en cuadros que no caen en un hueco,
 * los cuatro cantos y las paredes de cada hueco. Las esquinas de radio 10 del calado no se modelan: el hueco sale recto.
 */
function slabWithHoles(L: number, T: number, D: number, holes: [number, number, number, number][]): { positions: Float32Array; normals: Float32Array; indices: Uint16Array; min: Vec3; max: Vec3 } {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
    const pts = facing >= 0 ? [a, b, c, d] : [d, c, b, a], k = pos.length / 3;
    for (const p of pts) { pos.push(...p); nor.push(...n); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const x0 = -L / 2, x1 = L / 2, y0 = -T / 2, y1 = T / 2, z0 = -D / 2, z1 = D / 2;
  const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[1]])])].sort((a, b) => a - b), zs = [...new Set([z0, z1, ...holes.flatMap((h) => [h[2], h[3]])])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < zs.length; j++) {
    const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    if (holes.some((h) => cx > h[0] && cx < h[1] && cz > h[2] && cz < h[3])) continue;
    quad([xs[i], y1, zs[j]], [xs[i + 1], y1, zs[j]], [xs[i + 1], y1, zs[j + 1]], [xs[i], y1, zs[j + 1]], [0, 1, 0]);
    quad([xs[i], y0, zs[j]], [xs[i + 1], y0, zs[j]], [xs[i + 1], y0, zs[j + 1]], [xs[i], y0, zs[j + 1]], [0, -1, 0]);
  }
  const wall = (ax: number, az: number, bx: number, bz: number, n: Vec3) => quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], n);
  wall(x0, z0, x1, z0, [0, 0, -1]); wall(x0, z1, x1, z1, [0, 0, 1]); wall(x0, z0, x0, z1, [-1, 0, 0]); wall(x1, z0, x1, z1, [1, 0, 0]);
  // Las paredes del hueco miran hacia adentro de él.
  for (const [hx0, hx1, hz0, hz1] of holes) { wall(hx0, hz0, hx1, hz0, [0, 0, 1]); wall(hx0, hz1, hx1, hz1, [0, 0, -1]); wall(hx0, hz0, hx0, hz1, [1, 0, 0]); wall(hx1, hz0, hx1, hz1, [-1, 0, 0]); }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), indices: new Uint16Array(idx), min: [x0, y0, z0], max: [x1, y1, z1] };
}

function base64(bytes: Uint8Array): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1] ?? 0, c = bytes[i + 2] ?? 0;
    out += abc[a >> 2] + abc[((a & 3) << 4) | (b >> 4)] + (i + 1 < bytes.length ? abc[((b & 15) << 2) | (c >> 6)] : "=") + (i + 2 < bytes.length ? abc[c & 63] : "=");
  }
  return out;
}

/** Cubo unitario centrado en el origen: 24 vértices con normales y 36 índices. */
function unitCube(): { positions: Float32Array; normals: Float32Array; indices: Uint16Array } {
  const faces: { n: Vec3; u: Vec3; v: Vec3 }[] = [
    { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
    { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
    { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  ];
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  faces.forEach((f, i) => {
    for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(...([0, 1, 2].map((k) => 0.5 * (f.n[k] + su * f.u[k] + sv * f.v[k])) as Vec3));
      normals.push(...f.n);
    }
    indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint16Array(indices) };
}

const M = 0.001;
const mm = (v: number) => Math.round(v * M * 1e6) / 1e6;

function materialKey(materialId: string): string {
  const id = materialId.toLowerCase();
  const counter = id.match(/^countertop-(postformado|granito|cuarzo)$/);
  if (counter) return counter[1];
  if (id.includes("hdf")) return "hdf";
  if (id.includes("roble") || id.includes("oak") || id.includes("wood") || id.includes("madera")) return "wood";
  return "white";
}

/** Rectángulos macizos de un muro (u a lo largo del muro, y en altura) descontando puertas y ventanas. */
export function wallRects(room: Room, wall: WallSide, openings: Opening[] = room.openings.filter((o) => o.wall === wall)): { u0: number; u1: number; y0: number; y1: number }[] {
  const len = wallLength(room, wall), H = room.height;
  const ops = [...openings].sort((a, b) => a.offset - b.offset);
  const rects: { u0: number; u1: number; y0: number; y1: number }[] = [];
  let cursor = 0;
  for (const o of ops) {
    if (o.offset > cursor) rects.push({ u0: cursor, u1: o.offset, y0: 0, y1: H });
    if (o.sill > 0) rects.push({ u0: o.offset, u1: o.offset + o.width, y0: 0, y1: o.sill });
    if (o.sill + o.height < H) rects.push({ u0: o.offset, u1: o.offset + o.width, y0: o.sill + o.height, y1: H });
    cursor = Math.max(cursor, o.offset + o.width);
  }
  if (cursor < len) rects.push({ u0: cursor, u1: len, y0: 0, y1: H });
  return rects;
}

export function wallRectToBox(room: Room, wall: WallSide, r: { u0: number; u1: number; y0: number; y1: number }): AABB {
  const [ox, oz] = room.origin;
  const t = room.wallThickness[wall];
  switch (wall) {
    case "north": return { min: [ox + r.u0, r.y0, oz - t], max: [ox + r.u1, r.y1, oz] };
    case "south": return { min: [ox + room.width - r.u1, r.y0, oz + room.depth], max: [ox + room.width - r.u0, r.y1, oz + room.depth + t] };
    case "east": return { min: [ox + room.width, r.y0, oz + r.u0], max: [ox + room.width + t, r.y1, oz + r.u1] };
    case "west": return { min: [ox - t, r.y0, oz + room.depth - r.u1], max: [ox, r.y1, oz + room.depth - r.u0] };
  }
}

export function exportGltf(world: World): string {
  const cube = unitCube();
  const materialKeys = Object.keys(PALETTE);
  /** Mallas propias, después de la caja de cada material: los mesones con calados. */
  const extra: { name: string; material: number; geo: ReturnType<typeof slabWithHoles> }[] = [];
  const nodes: GltfNode[] = [];
  const add = (n: GltfNode): number => nodes.push(n) - 1;
  const boxNode = (name: string, box: AABB, material: string, extras?: Record<string, unknown>): number =>
    add({
      name,
      mesh: materialKeys.indexOf(material),
      translation: [mm((box.min[0] + box.max[0]) / 2), mm((box.min[1] + box.max[1]) / 2), mm((box.min[2] + box.max[2]) / 2)],
      scale: [mm(box.max[0] - box.min[0]), mm(box.max[1] - box.min[1]), mm(box.max[2] - box.min[2])],
      extras,
    });

  const roomNodes: number[] = [];
  for (const room of world.rooms) {
    const [ox, oz] = room.origin;
    const t = room.wallThickness;
    const wallNodes: number[] = [];
    for (const wall of ["north", "east", "south", "west"] as WallSide[]) {
      if (t[wall] <= 0) continue; // muro compartido: lo dibuja la habitación dueña
      wallRects(room, wall, effectiveOpenings(world, room, wall)).forEach((r, i) => wallNodes.push(boxNode(`${WALL_NAMES[wall]} ${i + 1}`, wallRectToBox(room, wall, r), "wall", { handy: { wall, thicknessMm: t[wall] } })));
    }
    // Esquinas: prolongan los muros norte y sur sobre el grosor de este y oeste.
    const corner = (name: string, x0: number, x1: number, z0: number, z1: number) => x1 > x0 && z1 > z0 && wallNodes.push(boxNode(name, { min: [x0, 0, z0], max: [x1, room.height, z1] }, "wall"));
    corner("esquina noroeste", ox - t.west, ox, oz - t.north, oz);
    corner("esquina noreste", ox + room.width, ox + room.width + t.east, oz - t.north, oz);
    corner("esquina suroeste", ox - t.west, ox, oz + room.depth, oz + room.depth + t.south);
    corner("esquina sureste", ox + room.width, ox + room.width + t.east, oz + room.depth, oz + room.depth + t.south);

    const floor = boxNode("Piso", { min: [ox - t.west, -100, oz - t.north], max: [ox + room.width + t.east, 0, oz + room.depth + t.south] }, "floor", { handy: { areaM2: roomArea(room) / 1e6 } });
    for (const blk of room.blocks ?? []) wallNodes.push(boxNode(blk.name, blockBox(room, blk), "wall", { handy: { block: blk.id, width: blk.width, depth: blk.depth, height: blk.height ?? room.height, ...(blk.kind ? { kind: blk.kind } : {}) } }));
    for (const pt of room.points ?? []) { const [x, y, z] = pointPosition(room, pt); wallNodes.push(boxNode(pt.name, { min: [x - 45, y - 60, z - 45], max: [x + 45, y + 60, z + 45] }, "white", { handy: { point: pt.id, kind: pt.kind } })); }
    const walls = add({ name: "Muros", children: wallNodes });

    const itemNodes: number[] = [];
    for (const item of world.items.filter((i) => i.roomId === room.id)) {
      const tr = itemTransform(room, item);
      const model = itemModel(item);
      const parts: number[] = [];
      for (const p of model.panels) {
        const units = panelInstances(p);
        units.forEach((u, i) => {
          const box = panelBox(p, u.placement);
          if (!box) return;
          // Un mesón con calados lleva su propia malla, con los huecos. Las medidas del calado van además en extras.
          if (p.cutouts?.length && u.placement?.normal === "y" && (u.placement.along ?? "x") === "x") {
            const cx = (box.min[0] + box.max[0]) / 2, cy = (box.min[1] + box.max[1]) / 2, cz = (box.min[2] + box.max[2]) / 2;
            const holes = p.cutouts.map((c): [number, number, number, number] => [mm(box.min[0] + c.x - cx), mm(box.min[0] + c.x + c.width - cx), mm(box.max[2] - c.y - c.depth - cz), mm(box.max[2] - c.y - cz)]);
            const mesh = materialKeys.length + extra.push({ name: `${item.name} · ${p.name}`, material: materialKeys.indexOf(materialKey(p.materialId)), geo: slabWithHoles(mm(box.max[0] - box.min[0]), mm(box.max[1] - box.min[1]), mm(box.max[2] - box.min[2]), holes) }) - 1;
            parts.push(add({ name: units.length > 1 ? `${p.name} ${i + 1}` : p.name, mesh, translation: [mm(cx), mm(cy), mm(cz)], extras: { handy: { panelId: p.id, lengthMm: p.height, widthMm: p.width, thicknessMm: p.thickness, materialId: p.materialId, edges: p.edgeBanding, cutouts: p.cutouts } } }));
            return;
          }
          parts.push(boxNode(units.length > 1 ? `${p.name} ${i + 1}` : p.name, box, materialKey(p.materialId), { handy: { panelId: p.id, ...(p.cornerRadius ? { cornerRadiusMm: p.cornerRadius, roundedCorners: p.roundedCorners } : {}), lengthMm: p.height, widthMm: p.width, thicknessMm: p.thickness, materialId: p.materialId, edges: p.edgeBanding } }));
        });
      }
      for (const b of model.bars ?? []) b.boxes.forEach((bx, i) => parts.push(boxNode(b.boxes.length > 1 ? `${b.name} ${i + 1}` : b.name, bx, "metal", { handy: { barId: b.id, profileId: b.profileId, lengthMm: b.length } })));
      for (const f of model.fixtures ?? []) parts.push(boxNode(f.name, f.box, "metal", { handy: { fixtureId: f.id, kind: f.kind } }));
      const half = (tr.rotationY * Math.PI) / 360;
      itemNodes.push(add({
        name: item.name,
        translation: [mm(tr.position[0]), mm(tr.position[1]), mm(tr.position[2])],
        rotation: [0, Math.round(Math.sin(half) * 1e6) / 1e6, 0, Math.round(Math.cos(half) * 1e6) / 1e6],
        children: parts,
        extras: { handy: { itemId: item.id, params: item.params, wall: item.wall, offsetMm: item.offset } },
      }));
    }
    const children = [walls, floor];
    if (itemNodes.length) children.push(add({ name: "Muebles", children: itemNodes }));
    // Las aberturas no son mallas (son huecos en los muros): van con la habitación, y las puertas con su bisagra y su sentido.
    const openings = room.openings.map((o) => ({ id: o.id, type: o.type, wall: o.wall, offsetMm: o.offset, widthMm: o.width, heightMm: o.height, sillMm: o.sill, ...(o.type === "door" ? { hinge: doorHinge(o), swing: doorSwing(o) } : {}) }));
    roomNodes.push(add({ name: room.name, children, extras: { handy: { roomId: room.id, widthMm: room.width, depthMm: room.depth, heightMm: room.height, ...(openings.length ? { openings } : {}) } } }));
  }
  const root = add({ name: `Handy · ${world.name}`, children: roomNodes });

  // Un solo buffer: la caja y luego cada malla propia, con cada vista alineada a 4 bytes.
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const bufferViews: { buffer: number; byteOffset: number; byteLength: number; target: number }[] = [];
  const view = (data: Float32Array | Uint16Array, target: number) => {
    const raw = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), pad = (4 - (raw.byteLength % 4)) % 4;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: raw.byteLength, target });
    chunks.push(raw, new Uint8Array(pad));
    offset += raw.byteLength + pad;
    return bufferViews.length - 1;
  };
  view(cube.positions, 34962); view(cube.normals, 34962); view(cube.indices, 34963);
  const accessors: Record<string, unknown>[] = [
    { bufferView: 0, componentType: 5126, count: 24, type: "VEC3", min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
    { bufferView: 1, componentType: 5126, count: 24, type: "VEC3" },
    { bufferView: 2, componentType: 5123, count: 36, type: "SCALAR" },
  ];
  const meshes = materialKeys.map((k, i) => ({ name: `caja-${k}`, primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: i }] }));
  for (const e of extra) {
    const n = e.geo.positions.length / 3, a = accessors.length;
    accessors.push({ bufferView: view(e.geo.positions, 34962), componentType: 5126, count: n, type: "VEC3", min: e.geo.min, max: e.geo.max });
    accessors.push({ bufferView: view(e.geo.normals, 34962), componentType: 5126, count: n, type: "VEC3" });
    accessors.push({ bufferView: view(e.geo.indices, 34963), componentType: 5123, count: e.geo.indices.length, type: "SCALAR" });
    meshes.push({ name: e.name, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: e.material }] });
  }
  const bytes = new Uint8Array(offset);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }

  const gltf = {
    asset: { version: "2.0", generator: "Handy" },
    scene: 0,
    scenes: [{ name: world.name, nodes: [root] }],
    nodes,
    meshes,
    materials: materialKeys.map((k) => ({ name: MATERIAL_NAME[k] ?? k, pbrMetallicRoughness: { baseColorFactor: [...PALETTE[k], 1], metallicFactor: 0, roughnessFactor: k === "floor" ? 0.9 : k === "granito" || k === "cuarzo" ? 0.35 : 0.7 } })),
    accessors,
    bufferViews,
    buffers: [{ byteLength: bytes.byteLength, uri: `data:application/octet-stream;base64,${base64(bytes)}` }],
  };
  return JSON.stringify(gltf, null, 1);
}
