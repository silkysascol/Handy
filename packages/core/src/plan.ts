import type { Millimeters } from "./model/index.js";
import type { Selection } from "./commands.js";
import { pointPosition } from "./electrical.js";
import {
  blockBox, blockEditProblem, blockWalls, cutoutProblem, floorPieces, doorHinge, doorSwing, doorSweep, innerWallProblem, innerWallRect, isCutout, itemBox, neighborAcross, openingProblem, openingsThrough, roomShape, slideRoom, swingConflicts, wallLength, wallNeighbors, SHAPE_WORDS, WALL_NAMES,
  type Block, type InnerWallInput, type Opening, type PointKind, type Room, type RoomShape, type WallSide, type World,
} from "./world.js";

/**
 * Plano 2D de la casa visto desde arriba: el norte del modelo arriba, x hacia el este (derecha) y z hacia
 * el sur (abajo, como el y de SVG). Todo en mm del mundo. `buildPlan` es solo geometría; `planSvg` la dibuja
 * y `describePlan` la cuenta en texto para la IA.
 */
export type PlanPoint = [number, number];
export interface PlanRect { x0: number; z0: number; x1: number; z1: number }

export interface PlanRoom {
  id: string;
  name: string;
  sel: Selection;
  /** Rectángulo interior. */
  rect: PlanRect;
  width: Millimeters;
  depth: Millimeters;
  /** Piso libre: el rectángulo menos los macizos, en m² con dos decimales. */
  areaM2: number;
  /** Contorno del piso libre, en mm: lo cambian los macizos pegados a un muro (o a otro macizo que lo está), no los sueltos. */
  perimeter: Millimeters;
  /** Dónde va la etiqueta: dentro del piso libre, lejos de macizos y, si se puede, de muebles. */
  label: { at: PlanPoint; size: number; lines: [string, string] };
  /** Muros que comparte, con quién. */
  shares: { wall: WallSide; roomId: string; roomName: string; theirWall: WallSide }[];
  /** La forma, si no es rectangular: en L, en U, en T u otra (por sus recortes). */
  shape?: Exclude<RoomShape, "rectangular">;
  /**
   * El contorno real del piso, si los macizos pegados a los muros lo cambian: un polígono por pedazo (el mayor primero), en mm de la
   * casa y en sentido horario. Sin valor, es el rectángulo.
   */
  outline?: PlanPoint[][];
  doors: number;
  windows: number;
  passes: number;
}

export interface PlanWall {
  roomId: string;
  wall: WallSide;
  sel: Selection;
  /** La misma pared vista desde la habitación vecina (que de su lado tiene grosor 0 o su propia mitad). */
  aliases: Selection[];
  /** Banda completa del muro, con las esquinas que cierra (los muros norte y sur las llevan). */
  band: PlanRect;
  /** La banda sin los huecos de puertas, ventanas y pasos. */
  rects: PlanRect[];
  thickness: Millimeters;
  /** Largo por dentro. */
  length: Millimeters;
}

export interface PlanOpening {
  roomId: string;
  id: string;
  type: "door" | "window" | "pass";
  wall: WallSide;
  sel: Selection;
  /** Hueco en el muro: de cara a cara del muro físico. */
  rect: PlanRect;
  /** Líneas finas: tres a lo largo en una ventana, dos de borde en un paso. */
  lines: [PlanPoint, PlanPoint][];
  /** Puerta: hoja abierta a 90° hacia donde abre, desde la bisagra; en una corrediza, la hoja recorrida, pegada al muro. */
  leaf?: [PlanPoint, PlanPoint];
  /** Puerta que gira: arco que barre la hoja, de la hoja abierta a la puerta cerrada. Es el de `doorSweep`. */
  arc?: { center: PlanPoint; radius: number; from: PlanPoint; to: PlanPoint; sweep: 0 | 1 };
  /** Puerta que gira: la habitación hacia donde abre (null: al exterior). */
  into?: string | null;
  /** Puerta corrediza: sin arco. */
  slide?: boolean;
  /** Algo queda donde abre (aviso door-swing): el barrido se pinta de color de aviso. */
  clash?: boolean;
}

export interface PlanBlock {
  roomId: string; id: string; name: string; sel: Selection; rect: PlanRect;
  /** No llega al techo: un muro bajo, un poyo. */
  low: boolean;
  /** Un recorte: a toda altura y pegado a un muro, cambia la forma del recinto. */
  cutout?: true;
  /** Un muro interior suelto. */
  partition?: true;
}

export interface PlanItem {
  id: string;
  name: string;
  roomId: string;
  sel: Selection;
  rect: PlanRect;
  /** Lado de la huella donde está el frente, en puntos cardinales del modelo. */
  front: WallSide;
  frontLine: [PlanPoint, PlanPoint];
  /** Colgado (no toca el piso): se dibuja a trazos. */
  hanging: boolean;
  /** Dónde va su nombre, si cabe: fuera de lo que tapa un mueble colgado encima y lejos de los símbolos de puntos. */
  label?: { at: PlanPoint; size: number; vertical: boolean };
}

export interface PlanPointMark { roomId: string; id: string; name: string; kind: PointKind; sel: Selection; at: PlanPoint; wall?: WallSide }

export interface PlanDim {
  roomId: string;
  wall: WallSide;
  value: Millimeters;
  from: PlanPoint;
  to: PlanPoint;
  text: PlanPoint;
  vertical: boolean;
  /** Dentro de la habitación: los muros compartidos llevan la cota de cada lado por dentro, para que no choquen. */
  inside: boolean;
  /** La cota de una cara de un recorte: `wall` es el lado del recorte donde está esa cara. */
  blockId?: string;
}

export interface Plan {
  name: string;
  rooms: PlanRoom[];
  walls: PlanWall[];
  openings: PlanOpening[];
  blocks: PlanBlock[];
  items: PlanItem[];
  points: PlanPointMark[];
  dims: PlanDim[];
  /** Tamaño de letra de las cotas, en mm del plano: crece con la casa para que se lea igual impreso. */
  textSize: number;
  /** Radio de los símbolos de puntos. */
  pointSize: number;
  /** Todo lo de arriba: bandas, cotas, etiquetas, muebles y puntos. */
  bounds: PlanRect;
}

const SIDES: WallSide[] = ["north", "east", "south", "west"];
/** Hacia dónde crece la medida "desde la izquierda" de cada muro, mirándolo desde dentro. */
const ALONG: Record<WallSide, PlanPoint> = { north: [1, 0], south: [-1, 0], east: [0, 1], west: [0, -1] };
/** Hacia dentro de la habitación. */
const INWARD: Record<WallSide, PlanPoint> = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] };
const FRONT_OF: Record<WallSide, WallSide> = { north: "south", south: "north", east: "west", west: "east" };
/** Ancho aproximado de una letra, en tamaños de letra. */
const CHAR = 0.58;
/** Distancia de la línea de cota a la cara exterior del muro. */
const DIM_GAP = 300;

const rect = (x0: number, z0: number, x1: number, z1: number): PlanRect => ({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) });
const area = (r: PlanRect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.z1 - r.z0);
const cross = (a: PlanRect, b: PlanRect) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));
const m2 = (mm2: number) => (Math.round(mm2 / 1e4) / 100).toFixed(2).replace(".", ",");
const meters = (mm: number) => (Math.round(mm / 10) / 100).toFixed(2).replace(".", ",");

/** Tramo a lo largo del eje del muro que ocupa una abertura, en coordenadas del mundo. */
function openingSpan(room: Room, wall: WallSide, offset: number, width: number): [number, number] {
  const [ox, oz] = room.origin;
  switch (wall) {
    case "north": return [ox + offset, ox + offset + width];
    case "south": return [ox + room.width - offset - width, ox + room.width - offset];
    case "east": return [oz + offset, oz + offset + width];
    case "west": return [oz + room.depth - offset - width, oz + room.depth - offset];
  }
}

/** Banda de un muro: los muros norte y sur cruzan las esquinas; este y oeste van entre ellos. */
function wallBand(room: Room, wall: WallSide): PlanRect {
  const [ox, oz] = room.origin, t = room.wallThickness, W = room.width, D = room.depth;
  switch (wall) {
    case "north": return rect(ox - t.west, oz - t.north, ox + W + t.east, oz);
    case "south": return rect(ox - t.west, oz + D, ox + W + t.east, oz + D + t.south);
    case "west": return rect(ox - t.west, oz, ox, oz + D);
    case "east": return rect(ox + W, oz, ox + W + t.east, oz + D);
  }
}

/** Contorno del piso libre: el borde entre el piso y el muro o un macizo que toca el muro. Los macizos sueltos son huecos y no cuentan. */
export function freePerimeter(room: Pick<Room, "width" | "depth" | "blocks">): Millimeters {
  const W = room.width, D = room.depth, blocks = room.blocks ?? [];
  const cut = (vals: number[], max: number) => [...new Set([0, max, ...vals.map((v) => Math.min(max, Math.max(0, v)))])].sort((a, b) => a - b);
  const xs = cut(blocks.flatMap((b) => [b.x, b.x + b.width]), W), zs = cut(blocks.flatMap((b) => [b.z, b.z + b.depth]), D);
  const nx = xs.length - 1, nz = zs.length - 1;
  const solid: boolean[][] = [];
  for (let i = 0; i < nx; i++) {
    solid.push([]);
    for (let j = 0; j < nz; j++) {
      const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
      solid[i].push(blocks.some((b) => cx > b.x && cx < b.x + b.width && cz > b.z && cz < b.z + b.depth));
    }
  }
  // Los macizos unidos al borde (directamente o por otro macizo) son parte del contorno.
  const outer = solid.map((col) => col.map(() => false));
  const queue: [number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if (solid[i][j] && (i === 0 || j === 0 || i === nx - 1 || j === nz - 1)) { outer[i][j] = true; queue.push([i, j]); }
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && b >= 0 && a < nx && b < nz && solid[a][b] && !outer[a][b]) { outer[a][b] = true; queue.push([a, b]); }
  }
  let perimeter = 0;
  const wall = (a: number, b: number) => a < 0 || b < 0 || a >= nx || b >= nz || outer[a][b];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (solid[i][j]) continue;
    const w = xs[i + 1] - xs[i], d = zs[j + 1] - zs[j];
    if (wall(i - 1, j)) perimeter += d;
    if (wall(i + 1, j)) perimeter += d;
    if (wall(i, j - 1)) perimeter += w;
    if (wall(i, j + 1)) perimeter += w;
  }
  return Math.round(perimeter);
}

/** Tamaño de letra de las cotas: 1/50 del lado mayor de la casa, en decenas de mm, entre 80 y 300. */
function textSizeFor(span: number): number {
  return Math.min(300, Math.max(80, Math.round(span / 50 / 10) * 10));
}

/**
 * Una abertura en el plano, vista desde la habitación que la guarda: su hueco de cara a cara del muro físico y, si es puerta, su hoja
 * y su arco (los de `doorSweep`: la bisagra en la cara del lado hacia donde abre) o, si es corrediza, la hoja recta a trazos pegada al
 * muro, del lado hacia donde corre. Sirve también para una abertura que todavía no está en el mundo (la del fantasma del visor).
 */
export function planOpening(world: World, room: Room, o: Pick<Opening, "id" | "type" | "wall" | "offset" | "width" | "height" | "sill" | "hinge" | "swing">): PlanOpening {
  const [a, b] = openingSpan(room, o.wall, o.offset, o.width);
  const [ox, oz] = room.origin;
  // La vecina que está al otro lado de esta abertura (un muro puede dar a dos).
  const n = neighborAcross(world, room, o.wall, a, b);
  // El muro físico va de la cara de esta habitación a la de la vecina, si la hay.
  const thick = room.wallThickness[o.wall] + (n ? n.room.wallThickness[n.wall] : 0);
  const face = o.wall === "north" ? oz : o.wall === "south" ? oz + room.depth : o.wall === "west" ? ox : ox + room.width;
  const out = o.wall === "north" || o.wall === "west" ? -1 : 1;
  const alongX = o.wall === "north" || o.wall === "south";
  const r = alongX ? rect(a, face, b, face + out * thick) : rect(face, a, face + out * thick, b);
  const at = (u: number, p: number): PlanPoint => (alongX ? [u, face + out * p] : [face + out * p, u]);
  const sel: Selection = { kind: "opening", roomId: room.id, openingId: o.id };
  const op: PlanOpening = { roomId: room.id, id: o.id, type: o.type, wall: o.wall, sel, rect: r, lines: [] };
  if (o.type === "window") op.lines = [0, 0.5, 1].map((f) => [at(a, thick * f), at(b, thick * f)] as [PlanPoint, PlanPoint]);
  else if (o.type === "pass") op.lines = [[at(a, 0), at(a, thick)], [at(b, 0), at(b, thick)]];
  else if (doorSwing(o) === "slide") {
    // La hoja recorrida hacia el lado de la bisagra, pegada a la cara de la habitación que la guarda: un poco hacia dentro, a trazos.
    const [ax, az] = ALONG[o.wall], [ix, iz] = INWARD[o.wall];
    const left = doorHinge(o) === "left";
    const end: PlanPoint = alongX ? [left === ax > 0 ? a : b, face] : [face, left === az > 0 ? a : b];
    const k = left ? -1 : 1, gap = Math.min(60, Math.max(20, thick / 3));
    const p0: PlanPoint = [end[0] + ix * gap, end[1] + iz * gap];
    // Si del lado hacia donde corre no hay muro para toda la hoja, se dibuja solo hasta el extremo del muro (la respuesta lo dice).
    const run = Math.max(0, Math.min(o.width, slideRoom(room, o)));
    op.leaf = [p0, [p0[0] + k * ax * run, p0[1] + k * az * run]];
    op.slide = true;
  } else {
    const s = doorSweep(world, room, { ...o, ownerRoomId: room.id })!;
    const [cx, cz] = s.center, R = s.radius;
    const open: PlanPoint = [cx + s.open[0] * R, cz + s.open[1] * R];
    const shut: PlanPoint = [cx + s.shut[0] * R, cz + s.shut[1] * R];
    op.leaf = [[cx, cz], open];
    // De la hoja abierta a la cerrada: el sentido del giro en pantalla sale del producto cruz.
    op.arc = { center: [cx, cz], radius: R, from: open, to: shut, sweep: s.open[0] * s.shut[1] - s.open[1] * s.shut[0] > 0 ? 1 : 0 };
    op.into = s.into;
  }
  return op;
}

export function buildPlan(world: World): Plan {
  const walls: PlanWall[] = [], openings: PlanOpening[] = [], blocks: PlanBlock[] = [], items: PlanItem[] = [], points: PlanPointMark[] = [], dims: PlanDim[] = [];
  // Las puertas que no abren enteras (aviso door-swing): su barrido se pinta de color de aviso.
  const clashing = new Set(swingConflicts(world).flatMap((c) => [`${c.sweep.roomId}:${c.sweep.openingId}`, ...(c.other ? [`${c.other.roomId}:${c.other.openingId}`] : [])]));
  for (const room of world.rooms) {
    for (const wall of SIDES) {
      const t = room.wallThickness[wall];
      if (t <= 0) continue;
      const band = wallBand(room, wall);
      const alongX = wall === "north" || wall === "south";
      // Las aberturas propias y las de todas las vecinas, recortadas a la cara de esta habitación: una puerta de la vecina
      // que sigue de largo no abre la esquina de este muro.
      const cuts = openingsThrough(world, room, wall).map((o) => openingSpan(room, wall, o.offset, o.width)).sort((a, b) => a[0] - b[0]);
      const rects: PlanRect[] = [];
      let cursor = alongX ? band.x0 : band.z0;
      const end = alongX ? band.x1 : band.z1;
      for (const [a, b] of cuts) {
        if (a > cursor) rects.push(alongX ? rect(cursor, band.z0, Math.min(a, end), band.z1) : rect(band.x0, cursor, band.x1, Math.min(a, end)));
        cursor = Math.max(cursor, b);
      }
      if (cursor < end) rects.push(alongX ? rect(cursor, band.z0, end, band.z1) : rect(band.x0, cursor, band.x1, end));
      walls.push({
        roomId: room.id, wall, sel: { kind: "wall", roomId: room.id, wall },
        aliases: wallNeighbors(world, room, wall).map((n) => ({ kind: "wall", roomId: n.room.id, wall: n.wall })),
        band, rects: rects.filter((r) => area(r) > 0), thickness: t, length: wallLength(room, wall),
      });
    }

    // Cada abertura una vez, en la habitación que la guarda.
    for (const o of room.openings) {
      const op = planOpening(world, room, o);
      if (clashing.has(`${room.id}:${o.id}`)) op.clash = true;
      openings.push(op);
    }

    for (const b of room.blocks ?? []) {
      const bb = blockBox(room, b);
      blocks.push({ roomId: room.id, id: b.id, name: b.name, sel: { kind: "block", roomId: room.id, blockId: b.id }, rect: rect(bb.min[0], bb.min[2], bb.max[0], bb.max[2]), low: b.height !== undefined && b.height < room.height, ...(isCutout(room, b) ? { cutout: true as const } : {}), ...(b.kind === "wall" ? { partition: true as const } : {}) });
    }

    for (const i of world.items.filter((x) => x.roomId === room.id)) {
      const bb = itemBox(room, i);
      const r = rect(bb.min[0], bb.min[2], bb.max[0], bb.max[2]);
      const front = FRONT_OF[i.wall];
      const frontLine: [PlanPoint, PlanPoint] = front === "south" ? [[r.x0, r.z1], [r.x1, r.z1]] : front === "north" ? [[r.x0, r.z0], [r.x1, r.z0]] : front === "east" ? [[r.x1, r.z0], [r.x1, r.z1]] : [[r.x0, r.z0], [r.x0, r.z1]];
      items.push({ id: i.id, name: i.name, roomId: room.id, sel: { kind: "item", itemId: i.id }, rect: r, front, frontLine, hanging: i.elevation > 0 });
    }

    for (const p of room.points ?? []) {
      const [x, , z] = pointPosition(room, p);
      points.push({ roomId: room.id, id: p.id, name: p.name, kind: p.kind, sel: { kind: "point", roomId: room.id, pointId: p.id }, at: [x, z], ...(p.kind !== "light" && p.wall ? { wall: p.wall } : {}) });
    }
  }

  // Tamaños de letra según la casa.
  const env = walls.reduce((e, w) => rect(Math.min(e.x0, w.band.x0), Math.min(e.z0, w.band.z0), Math.max(e.x1, w.band.x1), Math.max(e.z1, w.band.z1)), world.rooms.length ? rect(world.rooms[0].origin[0], world.rooms[0].origin[1], world.rooms[0].origin[0], world.rooms[0].origin[1]) : rect(0, 0, 0, 0));
  for (const room of world.rooms) {
    const [ox, oz] = room.origin;
    const r = rect(ox, oz, ox + room.width, oz + room.depth);
    Object.assign(env, rect(Math.min(env.x0, r.x0), Math.min(env.z0, r.z0), Math.max(env.x1, r.x1), Math.max(env.z1, r.z1)));
  }
  const textSize = textSizeFor(Math.max(env.x1 - env.x0, env.z1 - env.z0));
  const pointSize = Math.round(textSize * 0.6);
  // En el muro, el símbolo del punto va dentro de la habitación, apoyado en la cara.
  for (const p of points) if (p.wall) { const [ix, iz] = INWARD[p.wall]; p.at = [p.at[0] + ix * pointSize, p.at[1] + iz * pointSize]; }
  const symbols = points.map((p) => rect(p.at[0] - pointSize, p.at[1] - pointSize, p.at[0] + pointSize, p.at[1] + pointSize));
  for (const i of items) { const label = itemLabel(i, items, symbols, textSize); if (label) i.label = label; }

  // Cotas: el largo por dentro de cada muro, por fuera de la banda. Una habitación es un rectángulo y sus muros opuestos miden
  // lo mismo: si por fuera de un muro hay otra habitación (un muro compartido, o una vecina muy cerca), su cota no se repite
  // y basta la del muro de enfrente. Si los dos lados están tapados, la cota va por dentro de la habitación, una vez.
  const footprints = world.rooms.map((r) => ({ id: r.id, r: rect(r.origin[0] - r.wallThickness.west, r.origin[1] - r.wallThickness.north, r.origin[0] + r.width + r.wallThickness.east, r.origin[1] + r.depth + r.wallThickness.south) }));
  const insideShown: string[] = [];
  for (const room of world.rooms) {
    const [ox, oz] = room.origin;
    const dimFor = (wall: WallSide, inside: boolean): PlanDim => {
      const len = wallLength(room, wall), alongX = wall === "north" || wall === "south";
      const face = wall === "north" ? oz : wall === "south" ? oz + room.depth : wall === "west" ? ox : ox + room.width;
      const from = alongX ? ox : oz, to = from + len;
      const out = (wall === "north" || wall === "west" ? -1 : 1) * (inside ? -1 : 1);
      const line = inside ? face + out * DIM_GAP : face + out * (room.wallThickness[wall] + DIM_GAP);
      const textAt = line + out * (textSize * 0.35 + textSize / 2);
      const p = (u: number, v: number): PlanPoint => (alongX ? [u, v] : [v, u]);
      return { roomId: room.id, wall, value: len, from: p(from, line), to: p(to, line), text: p((from + to) / 2, textAt), vertical: !alongX, inside };
    };
    const clear = (d: PlanDim) => { const box = rect(d.from[0], d.from[1], d.to[0], d.to[1]), text = dimTextBox(d, textSize); return footprints.every((f) => f.id === room.id || (cross(f.r, box) <= 0 && cross(f.r, text) <= 0 && !(d.vertical ? box.x0 > f.r.x0 && box.x0 < f.r.x1 && box.z1 > f.r.z0 && box.z0 < f.r.z1 : box.z0 > f.r.z0 && box.z0 < f.r.z1 && box.x1 > f.r.x0 && box.x0 < f.r.x1))); };
    for (const pair of [["north", "south"], ["west", "east"]] as [WallSide, WallSide][]) {
      const outside = pair.map((w) => ({ w, d: dimFor(w, false), shared: wallNeighbors(world, room, w).length > 0 })).filter((c) => !c.shared && clear(c.d));
      if (outside.length) { for (const c of outside) dims.push(c.d); continue; }
      // Por dentro, una sola: la del primer muro cuya pareja del otro lado (un muro compartido igual) no la muestre ya.
      const twinKey = (w: WallSide) => { const n = wallNeighbors(world, room, w); return n.length === 1 ? `${n[0].room.id}:${n[0].wall}` : ""; };
      const pick = pair.find((w) => !insideShown.includes(twinKey(w)) || !twinKey(w));
      if (!pick) continue;
      const d = dimFor(pick, true);
      const n = wallNeighbors(world, room, pick);
      if (n.length === 1 && wallLength(n[0].room, n[0].wall) === d.value && (pick === "north" || pick === "south" ? n[0].room.origin[0] === ox : n[0].room.origin[1] === oz)) insideShown.push(`${room.id}:${pick}`);
      dims.push(d);
    }
    // Cada cara libre de un recorte lleva su cota, por el lado del piso (las dos caras de la L).
    for (const b of room.blocks ?? []) {
      if (!isCutout(room, b)) continue;
      for (const f of SIDES) {
        const room2 = f === "north" ? b.z : f === "south" ? room.depth - b.z - b.depth : f === "west" ? b.x : room.width - b.x - b.width;
        if (room2 <= 0) continue;
        const alongX = f === "north" || f === "south", out = f === "north" || f === "west" ? -1 : 1;
        const face = f === "north" ? oz + b.z : f === "south" ? oz + b.z + b.depth : f === "west" ? ox + b.x : ox + b.x + b.width;
        const from = alongX ? ox + b.x : oz + b.z, to = from + (alongX ? b.width : b.depth);
        const line = face + out * Math.min(DIM_GAP, room2 / 3), textAt = line + out * (textSize * 0.35 + textSize / 2);
        const p = (u: number, v: number): PlanPoint => (alongX ? [u, v] : [v, u]);
        dims.push({ roomId: room.id, wall: f, value: to - from, from: p(from, line), to: p(to, line), text: p((from + to) / 2, textAt), vertical: !alongX, inside: true, blockId: b.id });
      }
    }
  }

  const rooms: PlanRoom[] = world.rooms.map((room) => {
    const [ox, oz] = room.origin;
    const r = rect(ox, oz, ox + room.width, oz + room.depth);
    const free = room.width * room.depth - (room.blocks ?? []).reduce((a, b) => a + b.width * b.depth, 0);
    const perimeter = freePerimeter(room);
    const lines: [string, string] = [`${room.name} · ${m2(free)} m²`, `perímetro ${meters(perimeter)} m`];
    const widest = Math.max(lines[0].length, lines[1].length * 0.7);
    const size = Math.round(Math.max(textSize * 0.5, Math.min(textSize * 1.25, (room.width * 0.9) / (widest * CHAR), room.depth / 3)));
    const bw = widest * CHAR * size, bh = size * 2.1;
    // Candidatos en una cuadrícula: fuera de los macizos, tapando lo menos posible muebles, puntos y cotas de dentro, y cerca del centro.
    const solids = blocks.filter((b) => b.roomId === room.id).map((b) => b.rect);
    const soft = [
      ...items.filter((i) => i.roomId === room.id).map((i) => ({ r: i.rect, w: i.hanging ? 0.3 : 1 })),
      ...points.filter((p) => p.roomId === room.id).map((p) => ({ r: rect(p.at[0] - pointSize, p.at[1] - pointSize, p.at[0] + pointSize, p.at[1] + pointSize), w: 1 })),
      ...dims.filter((d) => d.inside && d.roomId === room.id).map((d) => ({ r: dimTextBox(d, textSize), w: 2 })),
    ];
    // Si los macizos parten la habitación, la etiqueta va en el pedazo más grande: los otros cuentan como macizo. Solo cuenta lo que
    // llega al techo: un muro bajo o un poyo se ve por encima y el piso se dibuja como siempre.
    const pieces = floorPieces(room);
    const others = pieces.slice(1).flatMap((pc) => pc.cells.map((c) => rect(c.x0 + ox, c.z0 + oz, c.x1 + ox, c.z1 + oz)));
    let best: { at: PlanPoint; hard: number; soft: number; dist: number } | undefined;
    const steps = 12;
    for (let gx = 0; gx <= steps; gx++) for (let gz = 0; gz <= steps; gz++) {
      const cx = room.width > bw ? ox + bw / 2 + ((room.width - bw) * gx) / steps : ox + room.width / 2;
      const cz = room.depth > bh ? oz + bh / 2 + ((room.depth - bh) * gz) / steps : oz + room.depth / 2;
      const box = rect(cx - bw / 2, cz - bh / 2, cx + bw / 2, cz + bh / 2);
      const hard = solids.reduce((a, s) => a + cross(box, s), 0) + others.reduce((a, s) => a + cross(box, s), 0);
      const softHit = soft.reduce((a, s) => a + cross(box, s.r) * s.w, 0);
      const dist = Math.hypot(cx - (ox + room.width / 2), cz - (oz + room.depth / 2));
      const c = { at: [Math.round(cx), Math.round(cz)] as PlanPoint, hard, soft: softHit, dist };
      if (!best || c.hard < best.hard - 1 || (Math.abs(c.hard - best.hard) <= 1 && (c.soft < best.soft - 1 || (Math.abs(c.soft - best.soft) <= 1 && c.dist < best.dist - 0.5)))) best = c;
    }
    const opens = SIDES.flatMap((w) => openingsThrough(world, room, w));
    const shape = roomShape(room);
    const reshaped = pieces.length > 1 || pieces[0].points.length !== 4 || pieces[0].area !== room.width * room.depth;
    return {
      id: room.id, name: room.name, sel: { kind: "room", roomId: room.id }, rect: r, width: room.width, depth: room.depth,
      areaM2: Math.round(free / 1e4) / 100, perimeter, label: { at: best!.at, size, lines },
      shares: SIDES.flatMap((w) => wallNeighbors(world, room, w).map((n) => ({ wall: w, roomId: n.room.id, roomName: n.room.name, theirWall: n.wall }))),
      doors: opens.filter((o) => o.type === "door").length, windows: opens.filter((o) => o.type === "window").length, passes: opens.filter((o) => o.type === "pass").length,
      ...(shape !== "rectangular" ? { shape } : {}),
      ...(reshaped ? { outline: pieces.map((pc) => pc.points.map(([x, z]): PlanPoint => [x + ox, z + oz])) } : {}),
    };
  });

  // Límites: todo lo que se dibuja de la casa.
  const parts: PlanRect[] = [
    ...walls.map((w) => w.band), ...rooms.map((r) => r.rect), ...blocks.map((b) => b.rect), ...items.map((i) => i.rect),
    ...points.map((p) => rect(p.at[0] - pointSize, p.at[1] - pointSize, p.at[0] + pointSize, p.at[1] + pointSize)),
    ...dims.flatMap((d) => [rect(d.from[0], d.from[1], d.to[0], d.to[1]), dimTextBox(d, textSize)]),
    ...rooms.map((r) => { const w = Math.max(r.label.lines[0].length, r.label.lines[1].length * 0.7) * CHAR * r.label.size, h = r.label.size * 2.1; return rect(r.label.at[0] - w / 2, r.label.at[1] - h / 2, r.label.at[0] + w / 2, r.label.at[1] + h / 2); }),
    ...openings.flatMap((o) => (o.leaf ? [o.rect, rect(o.leaf[0][0], o.leaf[0][1], o.leaf[1][0], o.leaf[1][1]), ...(o.arc ? [rect(o.arc.to[0], o.arc.to[1], o.leaf[1][0], o.leaf[1][1])] : [])] : [o.rect])),
  ];
  const bounds = parts.length ? parts.reduce((e, r) => rect(Math.min(e.x0, r.x0), Math.min(e.z0, r.z0), Math.max(e.x1, r.x1), Math.max(e.z1, r.z1))) : rect(0, 0, 1000, 1000);
  const round = (r: PlanRect): PlanRect => ({ x0: Math.floor(r.x0), z0: Math.floor(r.z0), x1: Math.ceil(r.x1), z1: Math.ceil(r.z1) });
  return { name: world.name, rooms, walls, openings, blocks, items, points, dims, textSize, pointSize, bounds: round(bounds) };
}

/**
 * Dónde escribir el nombre de un mueble. Un bajo con un alto colgado encima lo lleva en la franja que el alto no tapa
 * (la de su frente); si no cabe ahí, no lleva nombre. Tampoco va encima del símbolo de un punto: se corre a lo largo
 * del mueble, y si no hay sitio, no se escribe.
 */
function itemLabel(i: PlanItem, items: PlanItem[], symbols: PlanRect[], T: number): PlanItem["label"] | undefined {
  let a = i.rect;
  if (!i.hanging) {
    for (const h of items) {
      if (h === i || !h.hanging || cross(h.rect, a) <= 0) continue;
      a = i.front === "south" ? rect(a.x0, Math.max(a.z0, h.rect.z1), a.x1, a.z1)
        : i.front === "north" ? rect(a.x0, a.z0, a.x1, Math.min(a.z1, h.rect.z0))
        : i.front === "east" ? rect(Math.max(a.x0, h.rect.x1), a.z0, a.x1, a.z1)
        : rect(a.x0, a.z0, Math.min(a.x1, h.rect.x0), a.z1);
    }
  }
  const w = a.x1 - a.x0, h = a.z1 - a.z0;
  if (w <= 0 || h <= 0) return undefined;
  const vertical = h > w, long = Math.max(w, h), short = Math.min(w, h);
  const size = Math.min(T * 0.8, short * 0.45, long * 0.45), tw = i.name.length * CHAR * size;
  if (size < T * 0.4 || tw > long * 0.9) return undefined;
  const cx = (a.x0 + a.x1) / 2, cz = (a.z0 + a.z1) / 2, start = (vertical ? a.z0 : a.x0) + tw / 2, end = (vertical ? a.z1 : a.x1) - tw / 2;
  for (const f of [0.5, 0.3, 0.7, 0.15, 0.85, 0, 1]) {
    const u = start + (end - start) * f;
    const at: PlanPoint = vertical ? [cx, u] : [u, cz];
    const box = vertical ? rect(at[0] - size / 2, at[1] - tw / 2, at[0] + size / 2, at[1] + tw / 2) : rect(at[0] - tw / 2, at[1] - size / 2, at[0] + tw / 2, at[1] + size / 2);
    if (symbols.every((s) => cross(s, box) <= 0)) return { at: [Math.round(at[0]), Math.round(at[1])], size: Math.round(size), vertical };
  }
  return undefined;
}

/** Caja del texto de una cota: ancho por letras, alto de una letra; girada en los muros este y oeste. */
function dimTextBox(d: PlanDim, size: number): PlanRect {
  const w = String(d.value).length * CHAR * size, h = size;
  return d.vertical ? rect(d.text[0] - h / 2, d.text[1] - w / 2, d.text[0] + h / 2, d.text[1] + w / 2) : rect(d.text[0] - w / 2, d.text[1] - h / 2, d.text[0] + w / 2, d.text[1] + h / 2);
}

// ---------- Poner una abertura con un clic ----------

/** Medidas por defecto de lo que se pone con un clic en el plano: ancho, alto y antepecho. */
export const OPENING_DEFAULTS: Record<Opening["type"], { width: Millimeters; height: Millimeters; sill: Millimeters }> = {
  door: { width: 800, height: 2050, sill: 0 },
  window: { width: 1200, height: 1000, sill: 1000 },
  pass: { width: 900, height: 2100, sill: 0 },
};

/** Lo que saldría de un clic en un punto del plano con la herramienta Puerta, Ventana o Paso. */
export interface OpeningDraft {
  /** La habitación dueña del muro (la de la banda) y el muro, visto desde ella. */
  roomId: string;
  wall: WallSide;
  type: Opening["type"];
  offset: Millimeters;
  width: Millimeters;
  height: Millimeters;
  sill: Millimeters;
  /** Puertas: la bisagra en el extremo más cercano a una esquina; hacia dentro si el puntero está del lado de la dueña, si no hacia afuera. */
  hinge?: Opening["hinge"];
  swing?: Opening["swing"];
  /** Hacia qué habitación abre la puerta (null: al exterior). */
  into?: string | null;
  /** Largo del muro, para las cotas hasta sus extremos. */
  length: Millimeters;
  /** Por qué no se puede poner ahí; sin valor, se puede. */
  problem?: string;
}

/**
 * La abertura que pondría un clic en (x, z) del plano: sobre la banda de un muro (o a `pad` mm de ella), centrada en el puntero a lo largo
 * del muro, con imán cada 10 mm y, a `snap` mm o menos, a los extremos del muro y a los bordes de las otras aberturas. Queda en la
 * habitación dueña del muro, una sola vez. `null` si el punto no está sobre un muro.
 */
export function openingAt(world: World, x: number, z: number, type: Opening["type"], opts: { pad?: number; snap?: number; size?: Partial<{ width: number; height: number; sill: number }> } = {}): OpeningDraft | null {
  const pad = opts.pad ?? 0, snap = opts.snap ?? 40;
  let best: { room: Room; wall: WallSide; d: number } | undefined;
  for (const room of world.rooms) for (const wall of SIDES) {
    if (room.wallThickness[wall] <= 0) continue;
    const b = wallBand(room, wall);
    const d = Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));
    if (d > pad) continue;
    // En una esquina caben dos bandas: gana la del muro que el puntero tiene de frente (dentro de su largo).
    const [ox, oz] = room.origin, alongX = wall === "north" || wall === "south";
    const beside = alongX ? Math.max(ox - x, 0, x - (ox + room.width)) : Math.max(oz - z, 0, z - (oz + room.depth));
    const score = d * 10 + beside;
    if (!best || score < best.d) best = { room, wall, d: score };
  }
  if (!best) return null;
  const { room, wall } = best;
  const [ox, oz] = room.origin;
  const len = wallLength(room, wall);
  const size = { ...OPENING_DEFAULTS[type], ...opts.size };
  const along = wall === "north" ? x - ox : wall === "south" ? ox + room.width - x : wall === "east" ? z - oz : oz + room.depth - z;
  const raw = along - size.width / 2;
  const edges = [0, len - size.width, ...openingsThrough(world, room, wall).flatMap((o) => [o.offset + o.width, o.offset - size.width])];
  const near = edges.map((c) => ({ c, d: Math.abs(c - raw) })).filter((e) => e.d <= snap).sort((a, b) => a.d - b.d)[0];
  const offset = near ? near.c : Math.round(raw / 10) * 10;
  const draft: OpeningDraft = { roomId: room.id, wall, type, offset, width: size.width, height: size.height, sill: size.sill, length: len };
  if (type === "door") {
    // Del lado del puntero: la mitad del muro físico más cercana a la dueña abre hacia ella; la otra, hacia la vecina o hacia afuera.
    const [a, b] = openingSpan(room, wall, offset, size.width);
    const n = neighborAcross(world, room, wall, a, b);
    const thick = room.wallThickness[wall] + (n ? n.room.wallThickness[n.wall] : 0);
    const face = wall === "north" ? oz : wall === "south" ? oz + room.depth : wall === "west" ? ox : ox + room.width;
    const out = (wall === "north" || wall === "west" ? -1 : 1) * ((wall === "north" || wall === "south" ? z : x) - face);
    draft.swing = out <= thick / 2 ? "in" : "out";
    draft.hinge = offset <= len - offset - size.width ? "left" : "right";
    // Hacia una vecina que cubre solo una punta de la puerta, la bisagra va en la punta que da a ella: si no, la hoja abierta quedaría fuera.
    if (draft.swing === "out" && n) {
      const nf = n.wall === "north" || n.wall === "south" ? [n.room.origin[0], n.room.origin[0] + n.room.width] : [n.room.origin[1], n.room.origin[1] + n.room.depth];
      const alongX = wall === "north" || wall === "south";
      const covered = (hinge: "left" | "right") => {
        const s = doorSweep(world, room, { wall, type, offset, width: size.width, height: size.height, sill: size.sill, hinge, swing: "out" })!;
        const u = alongX ? s.center[0] : s.center[1];
        return u >= nf[0] - 0.5 && u <= nf[1] + 0.5;
      };
      const flip = draft.hinge === "left" ? "right" : "left";
      if (!covered(draft.hinge) && covered(flip)) draft.hinge = flip;
    }
    draft.into = draft.swing === "in" ? room.id : n?.room.id ?? null;
  }
  const problem = openingProblem(world, room.id, { wall, type, offset, width: size.width, height: size.height, sill: size.sill, ...(draft.hinge ? { hinge: draft.hinge, swing: draft.swing } : {}) });
  if (problem) draft.problem = problem;
  return draft;
}

/**
 * Imán para dibujar una habitación: cada coordenada se pega, a `tolerance` mm o menos, a las caras exteriores de los muros que hay
 * (y a su prolongación); si no, va a la rejilla de 10 mm. Devuelve también a qué cara se pegó, para dibujar la guía.
 */
export function snapToFaces(world: World, x: number, z: number, tolerance = 40): { x: number; z: number; guideX?: number; guideZ?: number } {
  const xs: number[] = [], zs: number[] = [];
  for (const r of world.rooms) {
    const [ox, oz] = r.origin, t = r.wallThickness;
    xs.push(ox - t.west, ox + r.width + t.east);
    zs.push(oz - t.north, oz + r.depth + t.south);
  }
  const pick = (v: number, lines: number[]) => lines.map((c) => ({ c, d: Math.abs(c - v) })).filter((e) => e.d <= tolerance).sort((a, b) => a.d - b.d)[0]?.c;
  const gx = pick(x, xs), gz = pick(z, zs);
  return { x: gx ?? Math.round(x / 10) * 10, z: gz ?? Math.round(z / 10) * 10, ...(gx !== undefined ? { guideX: gx } : {}), ...(gz !== undefined ? { guideZ: gz } : {}) };
}

// ---------- Recortes, muros interiores y macizos en el plano ----------

/** La habitación cuyo piso (por dentro de sus muros) tiene el punto (x, z) de la casa, o `undefined`. */
export function roomAt(world: World, x: number, z: number): Room | undefined {
  return world.rooms.find((r) => x >= r.origin[0] && x <= r.origin[0] + r.width && z >= r.origin[1] && z <= r.origin[1] + r.depth);
}

/** Las caras donde pega el imán dentro de una habitación, en mm desde su esquina noroeste: sus muros y las de sus macizos (menos `except`). */
function roomLines(room: Room, except?: string): { xs: number[]; zs: number[] } {
  const others = (room.blocks ?? []).filter((b) => b.id !== except);
  return { xs: [0, room.width, ...others.flatMap((b) => [b.x, b.x + b.width])], zs: [0, room.depth, ...others.flatMap((b) => [b.z, b.z + b.depth])] };
}

const nearest = (v: number, lines: number[], tolerance: number) => lines.map((c) => ({ c, d: Math.abs(c - v) })).filter((e) => e.d <= tolerance).sort((a, b) => a.d - b.d)[0]?.c;

/** Cuánto correr un tramo [a0, a1] para que uno de sus bordes quede sobre una cara a `tolerance` o menos (el más cercano); 0 si ninguno. */
function edgeSnap(a0: number, a1: number, lines: number[], tolerance: number): number {
  const c = [a0, a1].flatMap((a) => lines.map((l) => l - a)).filter((d) => Math.abs(d) <= tolerance).sort((p, q) => Math.abs(p) - Math.abs(q));
  return c[0] ?? 0;
}

/**
 * Imán dentro de una habitación: el punto (x, z) de la casa se pega, a `tolerance` mm o menos, a las caras interiores de los muros de
 * esa habitación y a las de sus macizos; si no, a la rejilla de 10 mm medida desde su esquina. Devuelve también en mm de la habitación.
 */
export function snapInRoom(room: Room, x: number, z: number, tolerance = 40, except?: string): { x: number; z: number; local: { x: number; z: number }; guideX?: number; guideZ?: number } {
  const [ox, oz] = room.origin, { xs, zs } = roomLines(room, except);
  const lx = Math.min(room.width, Math.max(0, x - ox)), lz = Math.min(room.depth, Math.max(0, z - oz));
  const gx = nearest(lx, xs, tolerance), gz = nearest(lz, zs, tolerance);
  const local = { x: gx ?? Math.round(lx / 10) * 10, z: gz ?? Math.round(lz / 10) * 10 };
  return { x: local.x + ox, z: local.z + oz, local, ...(gx !== undefined ? { guideX: gx + ox } : {}), ...(gz !== undefined ? { guideZ: gz + oz } : {}) };
}

/** Lo que saldría de arrastrar con la herramienta Recorte de `start` a `end` (mm de la casa) en una habitación. */
export interface CutoutDraft { roomId: string; rect: { x: number; z: number; width: number; depth: number }; problem?: string; /** Cómo queda el recinto, si cabe. */ shape?: RoomShape }

export function cutoutDraft(world: World, roomId: string, start: { x: number; z: number }, end: { x: number; z: number }, tolerance = 40): CutoutDraft {
  const room = world.rooms.find((r) => r.id === roomId)!;
  const a = snapInRoom(room, start.x, start.z, tolerance).local, b = snapInRoom(room, end.x, end.z, tolerance).local;
  const rect = { x: Math.min(a.x, b.x), z: Math.min(a.z, b.z), width: Math.abs(b.x - a.x), depth: Math.abs(b.z - a.z) };
  const problem = cutoutProblem(world, roomId, rect);
  return { roomId, rect, ...(problem ? { problem } : { shape: roomShape({ ...room, blocks: [...(room.blocks ?? []), { id: "nuevo", name: "Recorte", ...rect }] }) }) };
}

/** Lo que saldría de arrastrar con la herramienta Muro: un muro interior recto, horizontal o vertical según el arrastre dominante. */
export interface InnerWallDraft { roomId: string; wall: InnerWallInput; rect: { x: number; z: number; width: number; depth: number }; problem?: string; /** Parte la habitación en dos (se crea igual, con aviso). */ splits: boolean }

export function innerWallDraft(world: World, roomId: string, start: { x: number; z: number }, end: { x: number; z: number }, tolerance = 40, thickness = 100): InnerWallDraft {
  const room = world.rooms.find((r) => r.id === roomId)!, [ox, oz] = room.origin, { xs, zs } = roomLines(room);
  const along: "x" | "z" = Math.abs(end.x - start.x) >= Math.abs(end.z - start.z) ? "x" : "z";
  const [lines, max, crossLines, crossMax] = along === "x" ? [xs, room.width, zs, room.depth] : [zs, room.depth, xs, room.width];
  const [s, e, c] = along === "x" ? [start.x - ox, end.x - ox, start.z - oz] : [start.z - oz, end.z - oz, start.x - ox];
  // Cada extremo se pega a un muro o a un macizo cercano; si no, cada 10 mm.
  const tip = (v: number) => Math.min(max, Math.max(0, nearest(v, lines, tolerance) ?? Math.round(v / 10) * 10));
  const a = tip(Math.min(s, e)), b = tip(Math.max(s, e));
  // De través va centrado en el puntero; una de sus caras se pega a otra cara cercana.
  let c0 = c - thickness / 2;
  const shift = edgeSnap(c0, c0 + thickness, crossLines, tolerance);
  c0 = shift ? c0 + shift : Math.round(c0 / 10) * 10;
  c0 = Math.min(crossMax - thickness, Math.max(0, c0));
  const wall: InnerWallInput = { x: along === "x" ? a : c0, z: along === "x" ? c0 : a, length: b - a, along, thickness };
  const problem = innerWallProblem(world, roomId, wall);
  const rect = innerWallRect(wall);
  const splits = !problem && floorPieces(room, [...(room.blocks ?? []), { id: "nuevo", name: "Muro", ...rect }]).length > floorPieces(room).length;
  return { roomId, wall, rect, ...(problem ? { problem } : {}), splits };
}

/**
 * Adónde va un macizo que se arrastra a (x, z) (su esquina noroeste, en mm de su habitación): cada 10 mm, con imán a las caras de los
 * muros y de los otros macizos, sin salirse. Un recorte sigue pegado a los muros que tocaba: solo corre a lo largo. Si ahí no cabe
 * (`blockEditProblem`: las reglas de crearlo), se queda en lo más lejos que cabe en línea recta desde `from` (la última posición buena),
 * en la rejilla, y `problem` dice por qué.
 */
export function blockMoveTarget(world: World, roomId: string, blockId: string, x: number, z: number, opts: { tolerance?: number; from?: { x: number; z: number } } = {}): { x: number; z: number; problem?: string } {
  const room = world.rooms.find((r) => r.id === roomId)!, b = room.blocks!.find((k) => k.id === blockId)!, tol = opts.tolerance ?? 40;
  const { xs, zs } = roomLines(room, blockId), others = room.blocks!.filter((k) => k.id !== blockId);
  let tx = Math.round(x / 10) * 10, tz = Math.round(z / 10) * 10;
  tx += edgeSnap(tx, tx + b.width, xs, tol); tz += edgeSnap(tz, tz + b.depth, zs, tol);
  const stuck = isCutout(room, b) ? blockWalls(room, b) : [];
  if (stuck.includes("west")) tx = 0; else if (stuck.includes("east")) tx = room.width - b.width;
  if (stuck.includes("north")) tz = 0; else if (stuck.includes("south")) tz = room.depth - b.depth;
  tx = Math.min(room.width - b.width, Math.max(0, tx)); tz = Math.min(room.depth - b.depth, Math.max(0, tz));
  const problemAt = (px: number, pz: number) => blockEditProblem(world, roomId, blockId, { x: px, z: pz, width: b.width, depth: b.depth });
  const problem = problemAt(tx, tz);
  if (!problem) return { x: tx, z: tz };
  const from = opts.from ?? { x: b.x, z: b.z };
  if (problemAt(from.x, from.z)) return { x: from.x, z: from.z, problem };
  let lo = 0, hi = 1;
  const at = (k: number) => ({ x: Math.round(from.x + (tx - from.x) * k), z: Math.round(from.z + (tz - from.z) * k) });
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2, p = at(mid); if (problemAt(p.x, p.z)) hi = mid; else lo = mid; }
  // Lo último que cabe también va cada 10 mm: lo que no queda pegado a una cara se recoge hacia `from`, sin pasarse de él.
  const p = at(lo), gx = toGrid(p.x, from.x, [b.width], xs), gz = toGrid(p.z, from.z, [b.depth], zs);
  if ((gx !== p.x || gz !== p.z) && !problemAt(gx, gz)) return { x: gx, z: gz, problem };
  return { ...p, problem };
}

/**
 * `v` en la rejilla de 10 mm, recogido hacia `from` sin pasarse: así lo último que cabe no queda a 1 mm de un muro. Se queda como está si
 * ya cae en la rejilla o si un borde (en `v` y `v` más cada largo de `sizes`) queda justo sobre una cara de `lines`.
 */
function toGrid(v: number, from: number, sizes: number[], lines: number[]): number {
  if (v === from || v % 10 === 0 || [0, ...sizes].some((s) => lines.includes(v + s))) return v;
  const g = v > from ? Math.floor(v / 10) * 10 : Math.ceil(v / 10) * 10;
  return (g - from) * (v - from) < 0 ? from : g;
}

/**
 * Adónde llega el lado `side` de un macizo que se estira o se achica con su tirador hasta `value` (mm desde el muro oeste o el norte):
 * cada 10 mm, con imán a los muros y a los otros macizos, y al menos 50 mm por lado (300 de largo en un muro interior). Si no cabe
 * (`blockEditProblem`), se queda en lo más que cabe desde `from`.
 */
export function blockResizeTarget(world: World, roomId: string, blockId: string, side: WallSide, value: number, opts: { tolerance?: number; from?: number } = {}): { rect: { x: number; z: number; width: number; depth: number }; problem?: string } {
  const room = world.rooms.find((r) => r.id === roomId)!, b = room.blocks!.find((k) => k.id === blockId)!, tol = opts.tolerance ?? 40;
  const { xs, zs } = roomLines(room, blockId), others = room.blocks!.filter((k) => k.id !== blockId);
  const alongX = side === "east" || side === "west", lines = alongX ? xs : zs;
  // El lado contrario queda donde está.
  const lo0 = alongX ? b.x : b.z, hi0 = alongX ? b.x + b.width : b.z + b.depth, max = alongX ? room.width : room.depth;
  let v = nearest(value, lines, tol) ?? Math.round(value / 10) * 10;
  // Al menos 50 mm por lado; un muro interior, al menos 300 de largo (sus tiradores son sus extremos).
  const min = b.kind === "wall" ? 300 : 50, wanted = v;
  v = side === "west" || side === "north" ? Math.min(hi0 - min, Math.max(0, v)) : Math.max(lo0 + min, Math.min(max, v));
  const short = b.kind === "wall" && (side === "west" || side === "north" ? wanted > hi0 - min : wanted < lo0 + min) ? "Un muro interior mide al menos 300 mm de largo." : undefined;
  const rectFor = (p: number) => {
    const a = side === "west" || side === "north" ? p : lo0, c = side === "west" || side === "north" ? hi0 : p;
    return alongX ? { x: a, z: b.z, width: c - a, depth: b.depth } : { x: b.x, z: a, width: b.width, depth: c - a };
  };
  const problemAt = (p: number) => blockEditProblem(world, roomId, blockId, rectFor(p));
  const problem = problemAt(v);
  if (!problem) return { rect: rectFor(v), ...(short ? { problem: short } : {}) };
  const from = opts.from ?? (side === "west" || side === "north" ? lo0 : hi0);
  if (problemAt(from)) return { rect: rectFor(from), problem };
  let lo = from, hi = v;
  while (Math.abs(hi - lo) > 1) { const mid = Math.round((lo + hi) / 2); if (mid === lo || mid === hi) break; if (problemAt(mid)) hi = mid; else lo = mid; }
  // Cada 10 mm: lo último que cabe se recoge a la rejilla, salvo que quede justo sobre una cara.
  const g = toGrid(lo, from, [], lines);
  return { rect: rectFor(g !== lo && !problemAt(g) ? g : lo), problem };
}

/** Los lados de un macizo que llevan tirador: los que no tocan un muro; en un muro interior, solo sus dos extremos. */
export function blockHandles(room: Room, b: Block): WallSide[] {
  const stuck = blockWalls(room, b), ends: WallSide[] = b.kind === "wall" ? (b.depth > b.width ? ["north", "south"] : ["west", "east"]) : SIDES;
  return SIDES.filter((s) => ends.includes(s) && !stuck.includes(s));
}

/** Imán para trasladar una habitación: su huella (con sus muros) se pega, a `tolerance` o menos, a las caras exteriores de las otras; si no, cada 10 mm. */
export function snapRoomMove(world: World, roomIds: string[], dx: number, dz: number, tolerance = 40): { dx: number; dz: number; guideX?: number; guideZ?: number } {
  const ids = new Set(roomIds), mine = world.rooms.filter((r) => ids.has(r.id)), theirs = world.rooms.filter((r) => !ids.has(r.id));
  const fp = (r: Room) => [r.origin[0] - r.wallThickness.west, r.origin[1] - r.wallThickness.north, r.origin[0] + r.width + r.wallThickness.east, r.origin[1] + r.depth + r.wallThickness.south];
  const xs = theirs.flatMap((r) => [fp(r)[0], fp(r)[2]]), zs = theirs.flatMap((r) => [fp(r)[1], fp(r)[3]]);
  const pick = (d: number, edges: number[], lines: number[]) => {
    const c = edges.flatMap((e) => lines.map((l) => ({ d: l - e, l }))).filter((q) => Math.abs(q.d - d) <= tolerance).sort((p, q) => Math.abs(p.d - d) - Math.abs(q.d - d))[0];
    return c ? { v: Math.round(c.d), guide: c.l } : { v: Math.round(d / 10) * 10 };
  };
  const sx = pick(dx, mine.flatMap((r) => [fp(r)[0], fp(r)[2]]), xs), sz = pick(dz, mine.flatMap((r) => [fp(r)[1], fp(r)[3]]), zs);
  return { dx: sx.v, dz: sz.v, ...(sx.guide !== undefined ? { guideX: sx.guide } : {}), ...(sz.guide !== undefined ? { guideZ: sz.guide } : {}) };
}

// ---------- Dibujo ----------

export interface PlanSvgOptions {
  /** Lo seleccionado, marcado con el color de acento. */
  selected?: Selection;
  /** Con muebles (por defecto sí). */
  items?: boolean;
  /** Con cotas (por defecto sí). */
  dims?: boolean;
  /** Con nombre, barra de escala y flecha de norte (por defecto sí). El visor los pone aparte. */
  frame?: boolean;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const n = (v: number) => String(Math.round(v * 10) / 10);
const sameSel = (a: Selection, b?: Selection) => !!b && JSON.stringify(a) === JSON.stringify(b);
const selAttr = (s: Selection, extra = "") => ` data-sel="${esc(JSON.stringify(s))}"${extra}`;

/** Paleta clara de impresión. El visor la cambia con sus propios colores (selectores con más peso). */
export const PLAN_STYLE = `.handy-plan{font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
.handy-plan .plan-paper{fill:#ffffff}
.handy-plan .plan-room rect,.handy-plan .plan-room path{fill:#f4f2ed;stroke:none}
.handy-plan .plan-wall rect{fill:#2b2e31;stroke:none}
.handy-plan .plan-block rect{fill:#2b2e31;stroke:#2b2e31;stroke-width:1}
.handy-plan .plan-block.plan-low rect{fill:#b9bec3;stroke:#2b2e31;stroke-width:16;stroke-dasharray:60 40}
.handy-plan .plan-item rect{fill:#ffffff;stroke:#6b7178;stroke-width:14}
.handy-plan .plan-item.plan-hanging rect{fill:none;stroke-dasharray:70 50}
.handy-plan .plan-item .plan-front{stroke:#2b2e31;stroke-width:34;stroke-linecap:butt}
.handy-plan .plan-item text{fill:#56606a}
.handy-plan .plan-opening .plan-hole{fill:#ffffff;fill-opacity:0.01;stroke:none}
.handy-plan .plan-door .plan-leaf{stroke:#2b2e31;stroke-width:22}
.handy-plan .plan-door .plan-swing{fill:none;stroke:#6b7178;stroke-width:10;stroke-dasharray:40 30}
.handy-plan .plan-door .plan-leaf.plan-slide{stroke-dasharray:60 40}
.handy-plan .plan-door .plan-sweep{fill:#d97706;fill-opacity:0.18;stroke:none}
.handy-plan .plan-door.plan-clash .plan-swing{stroke:#b45309;stroke-width:16;stroke-dasharray:none}
.handy-plan .plan-window line{stroke:#1e7f86;stroke-width:12}
.handy-plan .plan-pass line{stroke:#2b2e31;stroke-width:14}
.handy-plan .plan-point circle,.handy-plan .plan-point rect,.handy-plan .plan-point path{fill:#ffffff;stroke:#2b2e31;stroke-width:12}
.handy-plan .plan-point line{stroke:#2b2e31;stroke-width:12}
.handy-plan .plan-water circle{fill:#4a90e2;stroke:#2563a8}
.handy-plan .plan-drain circle{fill:#ffffff;stroke:#5b6168}
.handy-plan .plan-drain .plan-dot{fill:#5b6168}
.handy-plan .plan-gas path{fill:#f2c200;stroke:#8a6d00}
.handy-plan .plan-light circle{fill:#fff3b8}
.handy-plan .plan-dim line{stroke:#56606a;stroke-width:8}
.handy-plan .plan-dim text{fill:#56606a}
.handy-plan .plan-label text{fill:#1b1f23}
.handy-plan .plan-label .plan-sub{fill:#56606a}
.handy-plan .plan-title{fill:#1b1f23;font-weight:700}
.handy-plan .plan-scale rect{fill:#1b1f23}
.handy-plan .plan-scale .plan-white{fill:#ffffff;stroke:#1b1f23;stroke-width:8}
.handy-plan .plan-scale text,.handy-plan .plan-north text{fill:#1b1f23}
.handy-plan .plan-north path{fill:#1b1f23}
.handy-plan .plan-selected rect,.handy-plan .plan-room.plan-selected rect,.handy-plan .plan-room.plan-selected path{fill:#C96F1E}
.handy-plan .plan-room.plan-selected rect,.handy-plan .plan-room.plan-selected path{fill-opacity:0.18;stroke:none}
.handy-plan .plan-item.plan-selected rect{fill:#C96F1E;fill-opacity:0.35;stroke:#C96F1E}
.handy-plan .plan-selected line,.handy-plan .plan-selected path{stroke:#C96F1E}
.handy-plan .plan-opening.plan-selected .plan-hole{fill:#C96F1E;fill-opacity:0.55}
.handy-plan .plan-point.plan-selected circle,.handy-plan .plan-point.plan-selected rect,.handy-plan .plan-point.plan-selected path{fill:#C96F1E;stroke:#C96F1E}
.handy-plan .plan-label text,.handy-plan .plan-dim text,.handy-plan .plan-item text{paint-order:stroke;stroke:#ffffff;stroke-opacity:0.85;stroke-linejoin:round}`;

/** Lo de dentro de una abertura en el SVG: el hueco, sus líneas y, si es puerta, su hoja y su arco (con el barrido relleno si choca). */
export function planOpeningMarkup(o: PlanOpening): string {
  const rr = (q: PlanRect) => `<rect x="${n(q.x0)}" y="${n(q.z0)}" width="${n(q.x1 - q.x0)}" height="${n(q.z1 - q.z0)}" class="plan-hole"/>`;
  const lines = o.lines.map(([p, q]) => `<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}"/>`).join("");
  const leaf = o.leaf ? `<line class="plan-leaf${o.slide ? " plan-slide" : ""}" x1="${n(o.leaf[0][0])}" y1="${n(o.leaf[0][1])}" x2="${n(o.leaf[1][0])}" y2="${n(o.leaf[1][1])}"/>` : "";
  const a = o.arc;
  const arc = a ? `${o.clash ? `<path class="plan-sweep" d="M${n(a.center[0])} ${n(a.center[1])}L${n(a.from[0])} ${n(a.from[1])}A${n(a.radius)} ${n(a.radius)} 0 0 ${a.sweep} ${n(a.to[0])} ${n(a.to[1])}Z"/>` : ""}<path class="plan-swing" d="M${n(a.from[0])} ${n(a.from[1])}A${n(a.radius)} ${n(a.radius)} 0 0 ${a.sweep} ${n(a.to[0])} ${n(a.to[1])}"/>` : "";
  return `${rr(o.rect)}${lines}${o.leaf && a ? `${leaf}${arc}` : leaf}`;
}

/** Escala de impresión que deja el plano en una hoja carta u A4 horizontal. */
const SCALES = [20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000];

function pointSymbol(p: PlanPointMark, r: number): string {
  const [x, z] = p.at;
  switch (p.kind) {
    case "outlet": return `<circle cx="${n(x)}" cy="${n(z)}" r="${n(r)}"/><line x1="${n(x - r)}" y1="${n(z)}" x2="${n(x + r)}" y2="${n(z)}"/>`;
    case "switch": return `<rect x="${n(x - r * 0.8)}" y="${n(z - r * 0.8)}" width="${n(r * 1.6)}" height="${n(r * 1.6)}"/><line x1="${n(x - r * 0.8)}" y1="${n(z + r * 0.8)}" x2="${n(x + r * 0.8)}" y2="${n(z - r * 0.8)}"/>`;
    case "data": return `<path d="M${n(x)} ${n(z - r)}L${n(x + r)} ${n(z + r * 0.8)}L${n(x - r)} ${n(z + r * 0.8)}Z"/>`;
    case "light": return `<circle cx="${n(x)}" cy="${n(z)}" r="${n(r)}"/><line x1="${n(x - r * 0.7)}" y1="${n(z - r * 0.7)}" x2="${n(x + r * 0.7)}" y2="${n(z + r * 0.7)}"/><line x1="${n(x - r * 0.7)}" y1="${n(z + r * 0.7)}" x2="${n(x + r * 0.7)}" y2="${n(z - r * 0.7)}"/>`;
    case "water": return `<circle cx="${n(x)}" cy="${n(z)}" r="${n(r * 0.8)}"/>`;
    case "drain": return `<circle cx="${n(x)}" cy="${n(z)}" r="${n(r * 0.8)}"/><circle class="plan-dot" cx="${n(x)}" cy="${n(z)}" r="${n(r * 0.3)}"/>`;
    case "gas": return `<path d="M${n(x)} ${n(z - r)}L${n(x + r)} ${n(z)}L${n(x)} ${n(z + r)}L${n(x - r)} ${n(z)}Z"/>`;
  }
}

/**
 * El plano como SVG completo: se abre en el navegador, se imprime a escala y lo usa el visor.
 * Cada cosa seleccionable lleva `data-sel` con la selección del intérprete en JSON.
 */
export function planSvg(world: World, opts: PlanSvgOptions = {}): string {
  const plan = buildPlan(world);
  const T = plan.textSize, b = plan.bounds, frame = opts.frame !== false;
  const isSel = (s: Selection, aliases: Selection[] = []) => sameSel(s, opts.selected) || aliases.some((a) => sameSel(a, opts.selected));
  const cls = (base: string, s: Selection, aliases?: Selection[]) => `${base}${isSel(s, aliases) ? " plan-selected" : ""}`;
  const r = (q: PlanRect, extra = "") => `<rect x="${n(q.x0)}" y="${n(q.z0)}" width="${n(q.x1 - q.x0)}" height="${n(q.z1 - q.z0)}"${extra}/>`;
  const out: string[] = [];

  // El piso: el rectángulo o, si los macizos pegados a los muros lo cambian, su contorno real (la L se lee como una L).
  const floor = (room: PlanRoom) => (room.outline ? `<path d="${room.outline.map((pc) => `M${pc.map(([x, z]) => `${n(x)} ${n(z)}`).join("L")}Z`).join("")}"/>` : r(room.rect));
  out.push(`<g class="plan-rooms">${plan.rooms.map((room) => `<g class="${cls("plan-room", room.sel)}"${selAttr(room.sel)}${room.shape ? ` data-shape="${room.shape}"` : ""}><title>${esc(room.name)}</title>${floor(room)}</g>`).join("")}</g>`);
  out.push(`<g class="plan-blocks">${plan.blocks.map((k) => `<g class="${cls(`plan-block${k.low ? " plan-low" : ""}${k.partition ? " plan-partition" : ""}`, k.sel)}"${selAttr(k.sel)}><title>${esc(k.name)}</title>${r(k.rect)}</g>`).join("")}</g>`);
  if (opts.items !== false) {
    out.push(`<g class="plan-items">${plan.items.map((i) => {
      const l = i.label;
      const text = l ? `<text x="${n(l.at[0])}" y="${n(l.at[1])}" font-size="${n(l.size)}" text-anchor="middle" dominant-baseline="central"${l.vertical ? ` transform="rotate(-90 ${n(l.at[0])} ${n(l.at[1])})"` : ""}>${esc(i.name)}</text>` : "";
      return `<g class="${cls(`plan-item${i.hanging ? " plan-hanging" : ""}`, i.sel)}"${selAttr(i.sel)} data-front="${i.front}"><title>${esc(i.name)}</title>${r(i.rect)}<line class="plan-front" x1="${n(i.frontLine[0][0])}" y1="${n(i.frontLine[0][1])}" x2="${n(i.frontLine[1][0])}" y2="${n(i.frontLine[1][1])}"/>${text}</g>`;
    }).join("")}</g>`);
  }
  out.push(`<g class="plan-walls">${plan.walls.map((w) => `<g class="${cls("plan-wall", w.sel, w.aliases)}"${selAttr(w.sel, w.aliases.length ? ` data-alias="${esc(JSON.stringify(w.aliases))}"` : "")}><title>${esc(world.rooms.find((x) => x.id === w.roomId)!.name)} · ${WALL_NAMES[w.wall]}</title>${w.rects.map((q) => r(q)).join("")}</g>`).join("")}</g>`);
  out.push(`<g class="plan-openings">${plan.openings.map((o) => {
    const what = o.type === "door" ? "Puerta" : o.type === "window" ? "Ventana" : "Paso";
    return `<g class="${cls(`plan-opening plan-${o.type}${o.clash ? " plan-clash" : ""}`, o.sel)}"${selAttr(o.sel)}><title>${what} · ${esc(world.rooms.find((x) => x.id === o.roomId)!.name)}</title>${planOpeningMarkup(o)}</g>`;
  }).join("")}</g>`);
  out.push(`<g class="plan-points">${plan.points.map((p) => `<g class="${cls(`plan-point plan-${p.kind}`, p.sel)}"${selAttr(p.sel)}><title>${esc(p.name)}</title>${pointSymbol(p, plan.pointSize)}</g>`).join("")}</g>`);
  if (opts.dims !== false) {
    const tick = T * 0.45;
    out.push(`<g class="plan-dims" font-size="${T}">${plan.dims.map((d) => {
      const [x0, z0] = d.from, [x1, z1] = d.to;
      const ticks = d.vertical ? [[x0 - tick, z0, x0 + tick, z0], [x1 - tick, z1, x1 + tick, z1]] : [[x0, z0 - tick, x0, z0 + tick], [x1, z1 - tick, x1, z1 + tick]];
      return `<g class="plan-dim${d.inside ? " plan-inside" : ""}" data-room="${esc(d.roomId)}" data-wall="${d.wall}"${d.blockId ? ` data-block="${esc(d.blockId)}"` : ""}><line x1="${n(x0)}" y1="${n(z0)}" x2="${n(x1)}" y2="${n(z1)}"/>${ticks.map((t) => `<line x1="${n(t[0])}" y1="${n(t[1])}" x2="${n(t[2])}" y2="${n(t[3])}"/>`).join("")}<text x="${n(d.text[0])}" y="${n(d.text[1])}" text-anchor="middle" dominant-baseline="central"${d.vertical ? ` transform="rotate(-90 ${n(d.text[0])} ${n(d.text[1])})"` : ""}>${d.value}</text></g>`;
    }).join("")}</g>`);
  }
  out.push(`<g class="plan-labels">${plan.rooms.map((room) => `<g class="plan-label" data-room="${esc(room.id)}"><text x="${n(room.label.at[0])}" y="${n(room.label.at[1] - room.label.size * 0.35)}" font-size="${room.label.size}" font-weight="600" text-anchor="middle" dominant-baseline="central">${esc(room.label.lines[0])}</text><text class="plan-sub" x="${n(room.label.at[0])}" y="${n(room.label.at[1] + room.label.size * 0.7)}" font-size="${n(room.label.size * 0.7)}" text-anchor="middle" dominant-baseline="central">${esc(room.label.lines[1])}</text></g>`).join("")}</g>`);

  // Marco: nombre arriba; barra de 1 m y flecha de norte abajo.
  let vb = { x: b.x0 - T, y: b.z0 - T, w: b.x1 - b.x0 + 2 * T, h: b.z1 - b.z0 + 2 * T };
  if (frame) {
    const top = T * 3.2, bottom = T * 5;
    vb = { x: b.x0 - T, y: b.z0 - top, w: Math.max(b.x1 - b.x0 + 2 * T, 1000 + T * 14), h: b.z1 - b.z0 + top + bottom };
    const y0 = b.z1 + T * 1.4, x0 = b.x0;
    out.push(`<text class="plan-title" x="${n(b.x0)}" y="${n(b.z0 - top + T * 1.8)}" font-size="${n(T * 1.6)}">${esc(world.name)}</text>`);
    out.push(`<g class="plan-scale">${r({ x0, z0: y0, x1: x0 + 500, z1: y0 + T * 0.4 })}${r({ x0: x0 + 500, z0: y0, x1: x0 + 1000, z1: y0 + T * 0.4 }, ` class="plan-white"`)}<text x="${n(x0)}" y="${n(y0 + T * 1.5)}" font-size="${n(T)}">0</text><text x="${n(x0 + 1000)}" y="${n(y0 + T * 1.5)}" font-size="${n(T)}" text-anchor="middle">1 m</text><text class="plan-scale-text" x="${n(x0 + 1000 + T * 2)}" y="${n(y0 + T * 0.4)}" font-size="${n(T)}" dominant-baseline="central">Escala 1:${scaleFor(vb)} · medidas en mm, por dentro</text></g>`);
    const north = world.site?.north ?? 0;
    const cx = vb.x + vb.w - T * 2, cy = b.z1 + T * 2.6, L = T * 1.6;
    out.push(`<g class="plan-north" transform="rotate(${n(-north)} ${n(cx)} ${n(cy)})"><path d="M${n(cx)} ${n(cy - L)}L${n(cx + L * 0.45)} ${n(cy + L * 0.6)}L${n(cx)} ${n(cy + L * 0.25)}L${n(cx - L * 0.45)} ${n(cy + L * 0.6)}Z"/><text x="${n(cx)}" y="${n(cy - L - T * 0.6)}" font-size="${n(T * 1.1)}" font-weight="700" text-anchor="middle">N</text></g>`);
  }
  const scale = scaleFor(vb);
  return `<svg xmlns="http://www.w3.org/2000/svg" class="handy-plan" viewBox="${n(vb.x)} ${n(vb.y)} ${n(vb.w)} ${n(vb.h)}" width="${n(vb.w / scale)}mm" height="${n(vb.h / scale)}mm" data-bounds="${b.x0} ${b.z0} ${b.x1} ${b.z1}">` +
    `<title>Plano · ${esc(world.name)}</title><style>${PLAN_STYLE}</style>` +
    `<rect class="plan-paper" x="${n(vb.x)}" y="${n(vb.y)}" width="${n(vb.w)}" height="${n(vb.h)}"/>${out.join("")}</svg>`;
}

function scaleFor(vb: { w: number; h: number }): number {
  return SCALES.find((s) => vb.w / s <= 267 && vb.h / s <= 180) ?? SCALES[SCALES.length - 1];
}

/** Los recintos en texto, para la IA: medidas por dentro, piso libre, perímetro, aberturas y con quién comparte muro. */
export function describePlan(world: World): string {
  const plan = buildPlan(world);
  const compass: Record<WallSide, string> = { north: "norte", east: "este", south: "sur", west: "oeste" };
  const lines = [`Plano de "${world.name}": ${plan.rooms.length} habitación(es). Medidas por dentro; el norte del modelo arriba.`];
  let total = 0;
  for (const r of plan.rooms) {
    total += Math.round(r.areaM2 * 100);
    const count = (k: number, one: string, many: string) => (k ? `${k} ${k === 1 ? one : many}` : "");
    const opens = [count(r.doors, "puerta", "puertas"), count(r.windows, "ventana", "ventanas"), count(r.passes, "paso", "pasos")].filter(Boolean).join(", ") || "sin puertas, ventanas ni pasos";
    const shares = r.shares.map((s) => `al ${compass[s.wall]} con ${s.roomName} por el ${WALL_NAMES[s.wall]}`);
    const form = r.shape ? `${SHAPE_WORDS[r.shape]}, ` : "";
    const cuts = plan.blocks.filter((b) => b.roomId === r.id && b.cutout).length;
    const around = r.shape ? `por fuera ${cuts > 1 ? "de los recortes" : "del recorte"}` : "por dentro";
    lines.push(`${r.name}: ${form}${meters(r.width)} x ${meters(r.depth)} m ${around}, ${r.areaM2.toFixed(2).replace(".", ",")} m² libres, perímetro ${meters(r.perimeter)} m; ${opens}${shares.length ? `; da ${shares.join(" y ")}` : ""}.`);
  }
  lines.push(`Total: ${(total / 100).toFixed(2).replace(".", ",")} m² libres.`);
  return lines.join("\n");
}
