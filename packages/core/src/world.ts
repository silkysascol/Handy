import type { FurnitureModel, HardwareItem, Millimeters } from "./model/index.js";
import { counterThickness, generateCabinet, type CabinetParams, type CountertopOptions } from "./generators/cabinet.js";
import { generateFrame, type FrameOptions } from "./generators/frame.js";
import { checkMotionCollisions, overlaps, type AABB, type Collision, type Obstacle } from "./collision.js";
import { validateFurniture, type Issue } from "./validate.js";
import { planFloor, type FloorSpec } from "./flooring.js";

/**
 * El "mundo" de Handy: el duplicado virtual de los espacios del usuario (su casa, su taller)
 * con los muebles colocados dentro. Es el contexto compartido sobre el que razonan la persona y la IA.
 *
 * Ejes del mundo (los mismos de glTF y three.js): X a la derecha, Y arriba, Z hacia el observador.
 * En planta se usa X y Z. Todo en milímetros enteros.
 */
import { describeElectrical, electricalIssues, pointProblem } from "./electrical.js";
import { applianceIssues, applianceModel, APPLIANCES } from "./appliances.js";

export type WallSide = "north" | "east" | "south" | "west";

export const WALL_NAMES: Record<WallSide, string> = { north: "muro norte", east: "muro este", south: "muro sur", west: "muro oeste" };

export interface Opening {
  id: string;
  wall: WallSide;
  type: "door" | "window" | "pass";
  /** Distancia desde el extremo izquierdo del muro, mirándolo desde dentro de la habitación. */
  offset: Millimeters;
  width: Millimeters;
  height: Millimeters;
  /** Altura del antepecho (ventanas). 0 para puertas. */
  sill: Millimeters;
  /**
   * Solo puertas: dónde va la bisagra, mirando el muro desde dentro de la habitación que guarda la puerta.
   * Sin valor, a la izquierda. En una corrediza dice hacia qué lado corre la hoja.
   */
  hinge?: DoorHinge;
  /** Solo puertas: hacia dentro de la habitación que la guarda, hacia afuera (la vecina o el exterior) o corrediza. Sin valor, hacia dentro. */
  swing?: DoorSwing;
}

export type DoorHinge = "left" | "right";
export type DoorSwing = "in" | "out" | "slide";
export const doorHinge = (o: Pick<Opening, "hinge">): DoorHinge => o.hinge ?? "left";
export const doorSwing = (o: Pick<Opening, "swing">): DoorSwing => o.swing ?? "in";
const FLIP_HINGE: Record<DoorHinge, DoorHinge> = { left: "right", right: "left" };
const FLIP_SWING: Record<DoorSwing, DoorSwing> = { in: "out", out: "in", slide: "slide" };

/** Por qué una abertura no puede llevar esa bisagra o ese sentido, o `undefined` si puede. */
function doorSideProblem(o: Pick<Opening, "type" | "hinge" | "swing">): string | undefined {
  if ((o.hinge !== undefined || o.swing !== undefined) && o.type !== "door") return `Solo las puertas tienen bisagra y sentido de giro: ${o.type === "window" ? "una ventana" : "un paso"} no abre.`;
  if (o.hinge !== undefined && o.hinge !== "left" && o.hinge !== "right") return `La bisagra va a la izquierda (left) o a la derecha (right), no "${String(o.hinge)}".`;
  if (o.swing !== undefined && o.swing !== "in" && o.swing !== "out" && o.swing !== "slide") return `La puerta abre hacia dentro (in), hacia afuera (out) o es corrediza (slide), no "${String(o.swing)}".`;
  return undefined;
}

/**
 * Macizo dentro de la habitación: una columna, un buitrón, una chimenea, un muro bajo, o una esquina
 * cerrada que convierte el rectángulo en una L. Ocupa piso, estorba a los muebles y se ve como muro.
 */
export interface Block {
  id: string;
  name: string;
  /** Esquina noroeste del macizo, medida desde la esquina interior noroeste de la habitación. */
  x: Millimeters;
  z: Millimeters;
  /** De oeste a este. */
  width: Millimeters;
  /** De norte a sur. */
  depth: Millimeters;
  /** Alto. Si falta, llega hasta el techo. */
  height?: Millimeters;
  /**
   * "wall": un muro interior suelto (un tabique) dentro de la habitación. Se dibuja y estorba igual que un macizo, pero no
   * cambia la forma del recinto y se describe como muro. Sin valor, el macizo de siempre.
   */
  kind?: "wall";
}

export type PointKind = "outlet" | "switch" | "data" | "light" | "water" | "drain" | "gas";

/**
 * Punto de instalación: eléctrico (toma, interruptor, datos, luz) o de servicio (agua, desagüe, gas).
 * Tomas, interruptores, datos y servicios van en un muro (`wall`, `offset`, `height`);
 * las luces van en el techo (`x` desde el muro oeste, `z` desde el muro norte).
 */
export interface ElectricPoint {
  id: string;
  name: string;
  kind: PointKind;
  wall?: WallSide;
  /** Distancia desde el extremo izquierdo del muro, mirándolo desde dentro. */
  offset?: Millimeters;
  /** Altura del centro de la caja sobre el piso terminado. */
  height?: Millimeters;
  x?: Millimeters;
  z?: Millimeters;
  /** Toma con protección de falla a tierra, para zonas húmedas. */
  gfci?: boolean;
}

/** Habitación rectangular, con macizos opcionales que la recortan. `origin` es la esquina interior noroeste (x mínimo, z mínimo). */
export interface Room {
  id: string;
  name: string;
  origin: [Millimeters, Millimeters];
  width: Millimeters; // a lo largo de X (muros norte y sur)
  depth: Millimeters; // a lo largo de Z (muros este y oeste)
  height: Millimeters;
  wallThickness: Record<WallSide, Millimeters>;
  openings: Opening[];
  /** Piso instalado o planeado en la habitación. */
  floor?: FloorSpec;
  /** Columnas, buitrones y esquinas cerradas. */
  blocks?: Block[];
  /** Tomas, interruptores, puntos de datos y luces. */
  points?: ElectricPoint[];
}

export interface PlacedItem {
  id: string;
  name: string;
  roomId: string;
  /** Mueble de tablero, estructura de tubo (entonces `params` solo aporta ancho, alto y fondo, y `frame` el resto) o electrodoméstico. */
  kind: "cabinet" | "frame" | "appliance";
  params: CabinetParams;
  frame?: FrameOptions;
  /** Qué electrodoméstico es, cuando `kind` es "appliance": fridge, range, washer, dishwasher, oven, microwave, dryer. */
  appliance?: { type: string };
  /** Muro contra el que apoya la espalda del mueble. */
  wall: WallSide;
  /** Distancia desde el extremo izquierdo del muro, mirándolo desde dentro. */
  offset: Millimeters;
  /** Altura sobre el piso (0 = apoyado; >0 = mueble colgado). */
  elevation: Millimeters;
  /**
   * Separación entre la espalda del mueble y su muro. Sin ella, el mueble va pegado al muro.
   * Con ella queda suelto en el cuarto (una mesa, una isla), mirando hacia donde mira ese muro.
   */
  gap?: Millimeters;
}

export interface World {
  version: 1;
  name: string;
  rooms: Room[];
  items: PlacedItem[];
  /** Dónde está la casa y hacia dónde mira, para el estudio de sol. */
  site?: Site;
  updatedAt?: string;
}

export interface Site {
  /** Nombre del lugar, si se dio una ciudad. */
  place?: string;
  /** Grados; norte positivo. */
  latitude: number;
  /** Grados; este positivo (América es negativo). */
  longitude: number;
  /** Horas respecto a UTC de la hora local (Colombia: -5). */
  utcOffset: number;
  /** Hacia dónde mira de verdad el "muro norte" del modelo, en grados desde el norte y en sentido horario. 0 = norte, 90 = este. */
  north: number;
}

export function createWorld(name: string): World {
  return { version: 1, name, rooms: [], items: [] };
}

export const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";

export function uniqueId(base: string, taken: string[]): string {
  let id = base;
  for (let i = 2; taken.includes(id); i++) id = `${base}-${i}`;
  return id;
}

export interface RoomInput {
  name: string;
  width: Millimeters;
  depth: Millimeters;
  height?: Millimeters;
  wallThickness?: Millimeters | Partial<Record<WallSide, Millimeters>>;
  origin?: [Millimeters, Millimeters];
}

export function addRoom(world: World, input: RoomInput): Room {
  if (input.width < 500 || input.depth < 500) throw new Error("La habitación debe medir al menos 500 x 500 mm.");
  const t = input.wallThickness;
  const thick = (side: WallSide) => (typeof t === "number" ? t : t?.[side] ?? 150);
  const room: Room = {
    id: uniqueId(slug(input.name), world.rooms.map((r) => r.id)),
    name: input.name,
    origin: input.origin ?? [0, 0],
    width: input.width,
    depth: input.depth,
    height: input.height ?? 2400,
    wallThickness: { north: thick("north"), east: thick("east"), south: thick("south"), west: thick("west") },
    openings: [],
  };
  world.rooms.push(room);
  return room;
}

export const wallLength = (room: Room, wall: WallSide): Millimeters => (wall === "north" || wall === "south" ? room.width : room.depth);

export const OPPOSITE: Record<WallSide, WallSide> = { north: "south", south: "north", east: "west", west: "east" };

/** Coordenada de la cara interior de un muro sobre su eje perpendicular, y su tramo a lo largo del otro eje. */
function wallFace(room: Room, wall: WallSide): { at: number; from: number; to: number } {
  const [ox, oz] = room.origin;
  switch (wall) {
    case "north": return { at: oz, from: ox, to: ox + room.width };
    case "south": return { at: oz + room.depth, from: ox, to: ox + room.width };
    case "west": return { at: ox, from: oz, to: oz + room.depth };
    case "east": return { at: ox + room.width, from: oz, to: oz + room.depth };
  }
}

/**
 * La habitación vecina con la que un muro se comparte, si la hay: sus caras interiores quedan separadas
 * exactamente por el grosor del muro (uno de los dos lados puede tener grosor 0 porque el muro es del otro).
 */
export function adjacentWall(world: World, room: Room, wall: WallSide): { room: Room; wall: WallSide } | null {
  const mine = wallFace(room, wall);
  const outward = wall === "north" || wall === "west" ? -1 : 1;
  for (const other of world.rooms) {
    if (other.id === room.id) continue;
    const theirs = wallFace(other, OPPOSITE[wall]);
    const gap = (theirs.at - mine.at) * outward;
    const thickness = room.wallThickness[wall] + other.wallThickness[OPPOSITE[wall]];
    if (thickness <= 0 || Math.abs(gap - thickness) > 5) continue;
    if (Math.min(mine.to, theirs.to) - Math.max(mine.from, theirs.from) < 100) continue;
    return { room: other, wall: OPPOSITE[wall] };
  }
  return null;
}

export type EffectiveOpening = Opening & { ownerRoomId: string };

/**
 * Aberturas que atraviesan un muro: las propias y las que la habitación vecina tiene en la cara opuesta
 * del mismo muro, llevadas a las distancias de este lado. Una puerta entre dos cuartos se guarda una sola vez.
 */
export function effectiveOpenings(world: World, room: Room, wall: WallSide): EffectiveOpening[] {
  const out: EffectiveOpening[] = room.openings.filter((o) => o.wall === wall).map((o) => ({ ...o, ownerRoomId: room.id }));
  const adj = adjacentWall(world, room, wall);
  if (!adj) return out;
  return out.concat(openingsFrom(room, wall, adj));
}

/**
 * Como `effectiveOpenings`, pero con las aberturas de todas las vecinas del muro, no solo de la primera.
 * Es lo que usa el plano: un muro que da a dos habitaciones lleva las puertas de las dos.
 */
export function openingsThrough(world: World, room: Room, wall: WallSide): EffectiveOpening[] {
  const out: EffectiveOpening[] = room.openings.filter((o) => o.wall === wall).map((o) => ({ ...o, ownerRoomId: room.id }));
  for (const n of wallNeighbors(world, room, wall)) out.push(...openingsFrom(room, wall, n));
  return out;
}

/** Las aberturas que la vecina guarda en su cara del muro, llevadas a las distancias de este lado y recortadas a su largo. */
function openingsFrom(room: Room, wall: WallSide, adj: { room: Room; wall: WallSide }): EffectiveOpening[] {
  const out: EffectiveOpening[] = [];
  const len = wallLength(room, wall);
  const mineStart = wallFace(room, wall).from, theirStart = wallFace(adj.room, adj.wall).from;
  for (const o of adj.room.openings) {
    if (o.wall !== adj.wall) continue;
    // Posición absoluta de la abertura a lo largo del eje del muro, vista desde la vecina.
    const reversedThere = adj.wall === "south" || adj.wall === "west";
    const absFrom = reversedThere ? theirStart + wallLength(adj.room, adj.wall) - o.offset - o.width : theirStart + o.offset;
    const reversedHere = wall === "south" || wall === "west";
    const here = reversedHere ? mineStart + len - (absFrom + o.width) : absFrom - mineStart;
    const from = Math.max(0, here), to = Math.min(len, here + o.width);
    if (to - from < 100) continue;
    // Una puerta vista desde la vecina: la bisagra queda al otro lado y lo que para la dueña es "hacia dentro" aquí es "hacia afuera".
    const side = o.type === "door" ? { hinge: FLIP_HINGE[doorHinge(o)], swing: FLIP_SWING[doorSwing(o)] } : {};
    out.push({ ...o, ...side, wall, offset: Math.round(from), width: Math.round(to - from), ownerRoomId: adj.room.id });
  }
  return out;
}

// ---------- Puertas: hacia dónde abren y qué barren ----------

/** Hacia dónde crece la medida "desde la izquierda" de cada muro, mirándolo desde dentro, y hacia dónde queda el interior. */
const ALONG_DIR: Record<WallSide, [number, number]> = { north: [1, 0], south: [-1, 0], east: [0, 1], west: [0, -1] };
const INWARD_DIR: Record<WallSide, [number, number]> = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] };

/** Tramo que ocupa una abertura a lo largo del eje del muro, en coordenadas del mundo (x en norte y sur, z en este y oeste). */
export function openingAxisSpan(room: Room, wall: WallSide, offset: number, width: number): [number, number] {
  const [ox, oz] = room.origin;
  switch (wall) {
    case "north": return [ox + offset, ox + offset + width];
    case "south": return [ox + room.width - offset - width, ox + room.width - offset];
    case "east": return [oz + offset, oz + offset + width];
    case "west": return [oz + room.depth - offset - width, oz + room.depth - offset];
  }
}

/** La vecina que está al otro lado de un tramo del muro (un muro puede dar a dos): la primera cuya cara se cruza con él. */
export function neighborAcross(world: World, room: Room, wall: WallSide, a: number, b: number): { room: Room; wall: WallSide } | undefined {
  return wallNeighbors(world, room, wall).find((x) => { const f = wallFace(x.room, x.wall); return Math.min(f.to, b) - Math.max(f.from, a) > 0; });
}

/** Lo que barre la hoja de una puerta que gira: un cuarto de círculo en planta, en la habitación hacia donde abre. */
export interface DoorSweep {
  /** La habitación que guarda la puerta, la puerta y su muro visto desde ella. */
  roomId: string;
  openingId: string;
  wall: WallSide;
  /** Hacia qué habitación abre; null si abre al exterior. */
  into: string | null;
  /** El muro de la puerta visto desde la habitación hacia donde abre. */
  intoWall: WallSide;
  /** La bisagra, en la cara del muro del lado hacia donde abre: [x, z] del mundo. */
  center: [number, number];
  /** El ancho de la puerta. */
  radius: number;
  /** Hacia dónde queda la hoja abierta (hacia dentro de `into`) y la cerrada (de la bisagra al otro marco), como vectores unitarios. */
  open: [number, number];
  shut: [number, number];
  /** Alto de la hoja: lo que está más arriba no estorba. */
  top: number;
}

type DoorLike = Pick<Opening, "wall" | "type" | "offset" | "width" | "height" | "sill" | "hinge" | "swing"> & { id?: string; ownerRoomId?: string };

/**
 * El barrido de una puerta mirada desde `room`, con su bisagra y su sentido vistos desde ahí (los de `effectiveOpenings`). Una puerta
 * de la vecina (`ownerRoomId`) da el mismo barrido que mirada desde su dueña. `null` si no gira: corrediza, ventana o paso.
 */
export function doorSweep(world: World, room: Room, o: DoorLike): DoorSweep | null {
  if (o.type !== "door" || doorSwing(o) === "slide") return null;
  const [a, b] = openingAxisSpan(room, o.wall, o.offset, o.width);
  const owner = o.ownerRoomId && o.ownerRoomId !== room.id ? world.rooms.find((r) => r.id === o.ownerRoomId) : undefined;
  const other = owner ? { room: owner, wall: OPPOSITE[o.wall] } : neighborAcross(world, room, o.wall, a, b);
  const alongX = o.wall === "north" || o.wall === "south";
  const [ax, az] = ALONG_DIR[o.wall], [ix, iz] = INWARD_DIR[o.wall];
  const left = doorHinge(o) === "left";
  const u = left === ((alongX ? ax : az) > 0) ? a : b;
  const shut: [number, number] = left ? [ax, az] : [-ax, -az];
  const face = wallFace(room, o.wall).at;
  let at: number, open: [number, number], into: string | null, intoWall: WallSide;
  if (doorSwing(o) === "in") { at = face; open = [ix, iz]; into = room.id; intoWall = o.wall; }
  else {
    const thick = room.wallThickness[o.wall] + (other ? other.room.wallThickness[other.wall] : 0);
    at = other ? wallFace(other.room, other.wall).at : face - (alongX ? iz : ix) * thick;
    open = [-ix, -iz]; into = other?.room.id ?? null; intoWall = other?.wall ?? OPPOSITE[o.wall];
  }
  // Sin ceros negativos: el mismo barrido visto desde las dos habitaciones es idéntico.
  const z = (v: [number, number]): [number, number] => [v[0] + 0, v[1] + 0];
  return {
    roomId: owner?.id ?? room.id, openingId: o.id ?? "", wall: owner ? OPPOSITE[o.wall] : o.wall, into, intoWall,
    center: z(alongX ? [u, at] : [at, u]), radius: o.width, open: z(open), shut: z(shut), top: o.sill + o.height,
  };
}

/** El barrido de cada puerta que gira, una vez, desde la habitación que la guarda. */
export function doorSweeps(world: World): DoorSweep[] {
  return world.rooms.flatMap((r) => r.openings.map((o) => doorSweep(world, r, { ...o, ownerRoomId: r.id })).filter((s): s is DoorSweep => !!s));
}

/** Caja del barrido en planta: [x0, z0, x1, z1]. */
export function sweepBounds(s: DoorSweep): [number, number, number, number] {
  const [cx, cz] = s.center, fx = cx + (s.open[0] + s.shut[0]) * s.radius, fz = cz + (s.open[1] + s.shut[1]) * s.radius;
  return [Math.min(cx, fx), Math.min(cz, fz), Math.max(cx, fx), Math.max(cz, fz)];
}

/** Cuánto se mete una huella rectangular en planta ([x0, z0, x1, z1]) en el barrido: el radio menos la distancia de la bisagra a ella; 0 si no lo toca. */
export function sweepReach(s: DoorSweep, r: [number, number, number, number]): number {
  const q = sweepBounds(s);
  const x0 = Math.max(r[0], q[0]), z0 = Math.max(r[1], q[1]), x1 = Math.min(r[2], q[2]), z1 = Math.min(r[3], q[3]);
  if (x1 - x0 <= 0.5 || z1 - z0 <= 0.5) return 0;
  const dx = Math.max(x0 - s.center[0], 0, s.center[0] - x1), dz = Math.max(z0 - s.center[1], 0, s.center[1] - z1);
  const reach = s.radius - Math.hypot(dx, dz);
  return reach > 0.5 ? reach : 0;
}

/** El barrido como polígono (la bisagra y el arco en `n` tramos), de la hoja abierta a la cerrada. */
export function sweepPolygon(s: DoorSweep, n = 24): [number, number][] {
  const pts: [number, number][] = [[s.center[0], s.center[1]]];
  for (let k = 0; k <= n; k++) {
    const t = (Math.PI / 2) * (k / n), c = Math.cos(t), si = Math.sin(t);
    pts.push([s.center[0] + s.radius * (s.open[0] * c + s.shut[0] * si), s.center[1] + s.radius * (s.open[1] * c + s.shut[1] * si)]);
  }
  return pts;
}

/** Área en mm² de lo que dos barridos tienen en común (recorte de polígonos convexos). */
export function sweepsOverlap(a: DoorSweep, b: DoorSweep): number {
  const ba = sweepBounds(a), bb = sweepBounds(b);
  if (Math.min(ba[2], bb[2]) - Math.max(ba[0], bb[0]) <= 0.5 || Math.min(ba[3], bb[3]) - Math.max(ba[1], bb[1]) <= 0.5) return 0;
  let poly = sweepPolygon(a);
  const clip = sweepPolygon(b);
  // El polígono de recorte en sentido antihorario (área con signo positiva) para que "dentro" sea a la izquierda de cada lado.
  const signed = (p: [number, number][]) => p.reduce((acc, [x, z], i) => { const [x2, z2] = p[(i + 1) % p.length]; return acc + x * z2 - x2 * z; }, 0) / 2;
  if (signed(clip) < 0) clip.reverse();
  for (let i = 0; i < clip.length && poly.length; i++) {
    const [px, pz] = clip[i], [qx, qz] = clip[(i + 1) % clip.length];
    const side = (p: [number, number]) => (qx - px) * (p[1] - pz) - (qz - pz) * (p[0] - px);
    const next: [number, number][] = [];
    for (let j = 0; j < poly.length; j++) {
      const cur = poly[j], prev = poly[(j + poly.length - 1) % poly.length];
      const sc = side(cur), sp = side(prev);
      const cut = (): [number, number] => { const t = sp / (sp - sc); return [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]; };
      if (sc >= 0) { if (sp < 0) next.push(cut()); next.push(cur); }
      else if (sp >= 0) next.push(cut());
    }
    poly = next;
  }
  return poly.length < 3 ? 0 : Math.abs(signed(poly));
}

/** Lo que estorba al abrir una puerta: un mueble, un electrodoméstico o un macizo en su barrido, por debajo de lo alto de la hoja, o el barrido de otra puerta. */
export interface SwingConflict {
  /** La habitación donde pasa: hacia donde abre la puerta. */
  roomId: string;
  sweep: DoorSweep;
  item?: PlacedItem;
  block?: Block;
  /** La otra puerta, cuando dos barridos se cruzan. */
  other?: DoorSweep;
}

/** Todos los estorbos al abrir puertas, habitación por habitación, en el orden del mundo. Una puerta al exterior no se revisa. */
export function swingConflicts(world: World): SwingConflict[] {
  const sweeps = doorSweeps(world), out: SwingConflict[] = [];
  for (const room of world.rooms) {
    const here = sweeps.filter((s) => s.into === room.id);
    if (!here.length) continue;
    const items = world.items.filter((i) => i.roomId === room.id);
    for (const s of here) {
      for (const item of items) {
        const b = itemBox(room, item);
        if (b.min[1] >= s.top - 0.5) continue;
        if (sweepReach(s, [b.min[0], b.min[2], b.max[0], b.max[2]]) > 0) out.push({ roomId: room.id, sweep: s, item });
      }
      for (const block of room.blocks ?? []) {
        const b = blockBox(room, block);
        if (sweepReach(s, [b.min[0], b.min[2], b.max[0], b.max[2]]) > 0) out.push({ roomId: room.id, sweep: s, block });
      }
    }
    // Dos hojas que se cruzan al abrir: con 1 cm² en común ya chocan.
    for (let a = 0; a < here.length; a++) for (let c = a + 1; c < here.length; c++) {
      if (sweepsOverlap(here[a], here[c]) > 100) out.push({ roomId: room.id, sweep: here[a], other: here[c] });
    }
  }
  return out;
}

/** "la puerta del muro este de Cocina": la puerta nombrada desde la habitación hacia donde abre. */
function swingDoorName(room: Room, s: DoorSweep): string {
  return `la puerta del ${WALL_NAMES[s.intoWall]} de ${room.name}`;
}

/**
 * Para la descripción del mundo: hacia dónde abre una puerta y su bisagra, vistas desde `room`. Solo si se dijo (la puerta guardada trae
 * bisagra o sentido): un mundo de antes se describe igual que siempre.
 */
function doorSideNote(world: World, room: Room, o: EffectiveOpening): string {
  if (o.type !== "door") return "";
  const stored = getRoom(world, o.ownerRoomId).openings.find((x) => x.id === o.id);
  if (!stored || (stored.hinge === undefined && stored.swing === undefined)) return "";
  const side = doorHinge(o) === "left" ? "izquierda" : "derecha";
  if (doorSwing(o) === "slide") return `, corrediza, corre hacia la ${side}`;
  const s = doorSweep(world, room, o);
  return `, abre hacia ${s?.into ? getRoom(world, s.into).name : "afuera"}, bisagra a la ${side}`;
}

/** Cómo queda una puerta, en una frase: "Puerta del muro este: abre hacia Baño, bisagra a la derecha mirando desde Cocina." */
export function describeDoor(world: World, roomId: string, openingId: string): string {
  const room = getRoom(world, roomId);
  const o = room.openings.find((x) => x.id === openingId);
  if (!o) throw new Error(`No existe la abertura "${openingId}" en ${room.name}.`);
  const what = o.type === "window" ? "Ventana" : o.type === "door" ? "Puerta" : "Paso";
  if (o.type !== "door") return `${what} del ${WALL_NAMES[o.wall]}: no abre, es un hueco${o.type === "window" ? " con vidrio" : ""}.`;
  return `Puerta del ${WALL_NAMES[o.wall]}: ${doorSideText(world, room, o)}.${slideNote(room, o)}`;
}

/** Cuánto muro hay del lado hacia donde corre una puerta corrediza, desde su marco hasta el extremo del muro. */
export function slideRoom(room: Room, o: Pick<Opening, "wall" | "offset" | "width" | "hinge">): number {
  return doorHinge(o) === "left" ? o.offset : wallLength(room, o.wall) - o.offset - o.width;
}

/**
 * Si una corrediza no tiene muro para correr entera hacia su lado, lo dice en una frase (con un espacio delante), y qué hacer;
 * si cabe, nada.
 */
export function slideNote(room: Room, o: Opening): string {
  if (o.type !== "door" || doorSwing(o) !== "slide") return "";
  const here = slideRoom(room, o);
  if (here >= o.width) return "";
  const side = doorHinge(o) === "left" ? "izquierda" : "derecha", there = doorHinge(o) === "left" ? "derecha" : "izquierda";
  const flip = slideRoom(room, { ...o, hinge: doorHinge(o) === "left" ? "right" : "left" }) >= o.width;
  return ` Ojo: a la ${side} solo hay ${here} mm de muro y la hoja mide ${o.width}.${flip ? ` Di "cambia la bisagra" para que corra hacia la ${there}.` : ""}`;
}

/** "abre hacia Baño, bisagra a la derecha mirando desde Cocina"; "corrediza, la hoja corre hacia la izquierda mirando desde Cocina". */
export function doorSideText(world: World, room: Room, o: Opening): string {
  const side = doorHinge(o) === "left" ? "izquierda" : "derecha";
  if (doorSwing(o) === "slide") return `corrediza, la hoja corre hacia la ${side} mirando desde ${room.name}`;
  const s = doorSweep(world, room, { ...o, ownerRoomId: room.id })!;
  return `abre hacia ${s.into ? getRoom(world, s.into).name : "afuera"}, bisagra a la ${side} mirando desde ${room.name}`;
}

export interface AttachInput extends Omit<RoomInput, "origin"> {
  /** Habitación existente a la que se pega la nueva. */
  to: string;
  /** Lado de la habitación existente donde queda la nueva. */
  side: WallSide;
  /** Desplazamiento a lo largo del muro compartido, desde su inicio (oeste o norte). */
  shift?: Millimeters;
}

/** Agrega una habitación pegada a otra: comparten el muro, que sigue siendo de la habitación existente. */
export function attachRoom(world: World, input: AttachInput): Room {
  const base = getRoom(world, input.to);
  const { to: _to, side, shift = 0, ...rest } = input;
  const t = base.wallThickness[side];
  if (t <= 0) throw new Error(`El ${WALL_NAMES[side]} de ${base.name} ya es compartido con otra habitación.`);
  const [bx, bz] = base.origin;
  const origin: [number, number] =
    side === "east" ? [bx + base.width + t, bz + shift] :
    side === "west" ? [bx - t - input.width, bz + shift] :
    side === "south" ? [bx + shift, bz + base.depth + t] :
    [bx + shift, bz - t - input.depth];
  const requested = rest.wallThickness;
  const thick = (w: WallSide) => (typeof requested === "number" ? requested : requested?.[w] ?? 150);
  return addRoom(world, { ...rest, origin, wallThickness: { north: thick("north"), east: thick("east"), south: thick("south"), west: thick("west"), [OPPOSITE[side]]: 0 } });
}

// ---------- Dibujar una habitación ----------

/** Rectángulo de caras interiores en el plano de la casa, en mm: x de oeste a este, z de norte a sur. */
export interface RoomRect { x0: Millimeters; z0: Millimeters; x1: Millimeters; z1: Millimeters }

export interface DrawRoomOptions {
  name?: string;
  /** Alto: el de la habitación a la que queda pegada, o 2400 si queda suelta. */
  height?: Millimeters;
  /** Grosor de los muros propios. Por defecto 150. */
  wallThickness?: Millimeters;
}

/** Con quién comparte muro una habitación dibujada, como lo diría `attachRoom`: la otra, su lado y el desplazamiento a lo largo de su muro. */
export interface RoomContact {
  /** Muro de la habitación nueva, que mide 0 porque es el de la otra. */
  wall: WallSide;
  roomId: string;
  roomName: string;
  /** El muro de la otra habitación: el lado donde queda la nueva. */
  side: WallSide;
  /** Desplazamiento a lo largo de ese muro, desde su extremo oeste o norte, entre las caras interiores. */
  shift: Millimeters;
}

export interface RoomDraft {
  rect: RoomRect;
  width: Millimeters;
  depth: Millimeters;
  height: Millimeters;
  wallThickness: Record<WallSide, Millimeters>;
  contacts: RoomContact[];
  /** Tramos de un muro compartido que el muro de la otra no cubre: quedan sin muro, como con `attachRoom`. */
  bare: { wall: WallSide; length: Millimeters }[];
  /** Por qué no se puede crear; sin valor, se puede. */
  problem?: string;
}

const footprintOf = (o: [number, number], W: number, D: number, t: Record<WallSide, number>): [number, number, number, number] => [o[0] - t.west, o[1] - t.north, o[0] + W + t.east, o[1] + D + t.south];

/**
 * Lo que saldría de dibujar una habitación con esas caras interiores, sin crearla: si un lado cae sobre la cara exterior de un muro
 * de otra habitación (a 5 mm o menos, con al menos 100 mm en común), queda pegada y comparte ese muro como con `attachRoom`:
 * su lado mide 0. Puede quedar pegada a varias, una por lado o más. `problem` dice por qué no se puede: menos de 500 x 500 por dentro,
 * o se monta sobre otra habitación o sus muros.
 */
export function previewRoom(world: World, rect: RoomRect, opts: DrawRoomOptions = {}): RoomDraft {
  const r: RoomRect = { x0: Math.round(Math.min(rect.x0, rect.x1)), z0: Math.round(Math.min(rect.z0, rect.z1)), x1: Math.round(Math.max(rect.x0, rect.x1)), z1: Math.round(Math.max(rect.z0, rect.z1)) };
  const T = Math.round(opts.wallThickness ?? 150);
  const contacts: RoomContact[] = [];
  // Cada lado se pega a la cara exterior de un muro con grosor de otra habitación; si cae a 5 mm o menos, se ajusta a ella.
  for (const wall of ["north", "east", "south", "west"] as WallSide[]) {
    const alongX = wall === "north" || wall === "south";
    for (const other of world.rooms) {
      const side = OPPOSITE[wall], t = other.wallThickness[side];
      if (t <= 0) continue;
      const f = wallFace(other, side), outer = f.at + (side === "north" || side === "west" ? -t : t);
      const mine = wall === "north" ? r.z0 : wall === "south" ? r.z1 : wall === "west" ? r.x0 : r.x1;
      if (Math.abs(mine - outer) > 5) continue;
      const [from, to] = alongX ? [r.x0, r.x1] : [r.z0, r.z1];
      if (Math.min(to, f.to) - Math.max(from, f.from) < 100) continue;
      if (wall === "north") r.z0 = outer; else if (wall === "south") r.z1 = outer; else if (wall === "west") r.x0 = outer; else r.x1 = outer;
      contacts.push({ wall, roomId: other.id, roomName: other.name, side, shift: 0 });
    }
  }
  // El desplazamiento se mide con el rectángulo ya ajustado por todos sus lados: el de attachRoom para la misma habitación.
  for (const c of contacts) {
    const f = wallFace(getRoom(world, c.roomId), c.side);
    c.shift = (c.wall === "north" || c.wall === "south" ? r.x0 : r.z0) - f.from;
  }
  const width = r.x1 - r.x0, depth = r.z1 - r.z0;
  const wallThickness: Record<WallSide, number> = { north: T, east: T, south: T, west: T };
  for (const c of contacts) wallThickness[c.wall] = 0;
  const height = Math.round(opts.height ?? (contacts.length ? getRoom(world, contacts[0].roomId).height : 2400));
  const draft: RoomDraft = { rect: r, width, depth, height, wallThickness, contacts, bare: [] };
  if (width < 500 || depth < 500) return { ...draft, problem: `Una habitación mide al menos 500 x 500 mm por dentro; esta mediría ${Math.max(0, width)} x ${Math.max(0, depth)}.` };
  if (height < 1800) return { ...draft, problem: "El alto debe ser de al menos 1800 mm." };
  // Que no se monte: su huella (con sus muros) no puede pisar la de otra habitación (con los suyos).
  const mine = footprintOf([r.x0, r.z0], width, depth, wallThickness);
  for (const other of world.rooms) {
    const theirs = footprintOf(other.origin, other.width, other.depth, other.wallThickness);
    const ox = Math.min(mine[2], theirs[2]) - Math.max(mine[0], theirs[0]), oz = Math.min(mine[3], theirs[3]) - Math.max(mine[1], theirs[1]);
    if (ox <= 0 || oz <= 0) continue;
    const [ix, iz] = other.origin;
    const inside = Math.min(mine[2], ix + other.width) - Math.max(mine[0], ix) > 0 && Math.min(mine[3], iz + other.depth) - Math.max(mine[1], iz) > 0;
    return { ...draft, problem: inside ? `Se monta sobre ${other.name}.` : `Se monta sobre los muros de ${other.name}.` };
  }
  // Lo que el muro de la otra no cubre de un lado compartido queda sin muro: se avisa, como pasa con attachRoom.
  for (const wall of [...new Set(contacts.map((c) => c.wall))]) {
    const alongX = wall === "north" || wall === "south";
    const [from, to] = alongX ? [r.x0, r.x1] : [r.z0, r.z1];
    const covers = contacts.filter((c) => c.wall === wall).map((c) => { const o = getRoom(world, c.roomId), fp = footprintOf(o.origin, o.width, o.depth, o.wallThickness); return alongX ? [fp[0], fp[2]] : [fp[1], fp[3]]; }).sort((a, b) => a[0] - b[0]);
    let covered = 0, cursor = from;
    for (const [a, b] of covers) { const s0 = Math.max(a, cursor), e = Math.min(b, to); if (e > s0) { covered += e - s0; cursor = e; } }
    if (to - from - covered > 0) draft.bare.push({ wall, length: Math.round(to - from - covered) });
  }
  return draft;
}

/** Por qué no se puede dibujar una habitación con esas caras interiores, o `undefined` si se puede. */
export function roomProblem(world: World, rect: RoomRect, opts: DrawRoomOptions = {}): string | undefined {
  return previewRoom(world, rect, opts).problem;
}

/** Nombre libre para una habitación nueva: "Habitación 3", o el siguiente número que no esté usado. */
export function nextRoomName(world: World): string {
  for (let n = world.rooms.length + 1; ; n++) {
    const name = `Habitación ${n}`;
    if (!world.rooms.some((r) => r.name.toLowerCase() === name.toLowerCase())) return name;
  }
}

/**
 * Crea una habitación con esas caras interiores: suelta, o pegada a las que toque por fuera (comparte su muro como con `attachRoom`,
 * con su lado en 0). Si no se puede, lanza un error con el motivo y no cambia nada.
 */
export function drawRoom(world: World, rect: RoomRect, opts: DrawRoomOptions = {}): { room: Room; draft: RoomDraft } {
  const draft = previewRoom(world, rect, opts);
  if (draft.problem) throw new Error(draft.problem);
  const room = addRoom(world, { name: opts.name?.trim() || nextRoomName(world), width: draft.width, depth: draft.depth, height: draft.height, origin: [draft.rect.x0, draft.rect.z0], wallThickness: draft.wallThickness });
  return { room, draft };
}

/** "Habitación 3: 1850 x 1650 mm; comparte su muro oeste con Cocina y su muro norte con Baño." */
export function describeDrawnRoom(room: Room, draft: RoomDraft): string {
  const shares = draft.contacts.map((c) => `su ${WALL_NAMES[c.wall]} con ${c.roomName}`);
  const bare = draft.bare.map((b) => `${b.length} mm de su ${WALL_NAMES[b.wall]}`);
  return `${room.name}: ${room.width} x ${room.depth} mm${shares.length ? `; comparte ${shares.join(" y ")}` : ", suelta"}.${bare.length ? ` Ojo: ${bare.join(" y ")} ${bare.length > 1 || draft.bare[0].length !== 1 ? "quedan" : "queda"} sin muro, porque el de la otra habitación no llega hasta allá.` : ""}`;
}

export function getRoom(world: World, roomId: string): Room {
  const room = world.rooms.find((r) => r.id === roomId);
  if (!room) throw new Error(`No existe la habitación "${roomId}". Disponibles: ${world.rooms.map((r) => r.id).join(", ") || "ninguna"}.`);
  return room;
}

export type OpeningInput = Omit<Opening, "id" | "sill"> & { sill?: Millimeters };

/** La primera abertura del mismo muro (propia o de una vecina, del otro lado) sobre la que se montaría esta: se cruzan a lo largo y en altura. */
function openingOverlap(world: World, room: Room, input: OpeningInput, except?: string): EffectiveOpening | undefined {
  const sill = input.sill ?? (input.type === "window" ? 1000 : 0);
  return openingsThrough(world, room, input.wall).find((o) => !(o.ownerRoomId === room.id && o.id === except)
    && Math.min(o.offset + o.width, input.offset + input.width) - Math.max(o.offset, input.offset) > 0
    && Math.min(o.sill + o.height, sill + input.height) - Math.max(o.sill, sill) > 0);
}

/**
 * Por qué una abertura no se puede poner así, o `undefined` si se puede: se sale del muro, el muro es más corto,
 * supera el alto de la habitación, se monta sobre otra abertura del mismo muro (de cualquiera de los dos lados),
 * o pide bisagra o sentido sin ser puerta. `except`: una abertura de la habitación que no cuenta (la que se mueve).
 */
export function openingProblem(world: World, roomId: string, input: OpeningInput, except?: string): string | undefined {
  const room = world.rooms.find((r) => r.id === roomId);
  if (!room) return `No existe la habitación "${roomId}".`;
  if (!WALL_NAMES[input.wall]) return `No existe el muro "${input.wall}": usa north, east, south o west.`;
  const side = doorSideProblem(input);
  if (side) return side;
  const what = input.type === "window" ? "una ventana" : input.type === "door" ? "una puerta" : "un paso";
  const len = wallLength(room, input.wall);
  if (!(input.width > 0) || !(input.height > 0)) return "El ancho y el alto deben ser mayores que 0.";
  if (input.width > len) return `El ${WALL_NAMES[input.wall]} mide ${len} mm: no cabe ${what} de ${input.width}.`;
  if (input.offset < 0 || input.offset + input.width > len) return `Se sale del ${WALL_NAMES[input.wall]}: iría de ${input.offset} a ${input.offset + input.width} mm y el muro mide ${len}.`;
  const sill = input.sill ?? (input.type === "window" ? 1000 : 0);
  if (sill < 0 || sill + input.height > room.height) return `Supera el alto de ${room.name}, que mide ${room.height} mm.`;
  const over = openingOverlap(world, room, input, except);
  if (over) return `Se monta sobre ${OPENING_WORD(over)} que va de ${over.offset} a ${over.offset + over.width} mm en ese muro${over.ownerRoomId !== room.id ? ` (es de ${getRoom(world, over.ownerRoomId).name})` : ""}.`;
  return undefined;
}

export function addOpening(world: World, roomId: string, input: OpeningInput): Opening {
  const room = getRoom(world, roomId);
  const len = wallLength(room, input.wall);
  if (input.offset < 0 || input.offset + input.width > len) throw new Error(`La abertura no cabe en el ${WALL_NAMES[input.wall]} (largo ${len} mm).`);
  const sill = input.sill ?? (input.type === "window" ? 1000 : 0);
  if (sill + input.height > room.height) throw new Error("La abertura supera la altura de la habitación.");
  const side = doorSideProblem(input);
  if (side) throw new Error(side);
  // Montarse sobre otra abertura no se rechaza aquí, como antes: lo cuida `openingProblem` donde se pone con un clic.
  const { hinge, swing, ...rest } = input;
  const opening: Opening = { ...rest, sill, id: uniqueId(`${input.type}-${input.wall}`, room.openings.map((o) => o.id)), ...(hinge !== undefined ? { hinge } : {}), ...(swing !== undefined ? { swing } : {}) };
  room.openings.push(opening);
  return opening;
}

// ---------- Geometría ----------

// ---------- Macizos: columnas, buitrones y esquinas cerradas ----------

/** Caja del macizo en el mundo. */
export function blockBox(room: Room, b: Block): AABB {
  const [ox, oz] = room.origin;
  return { min: [ox + b.x, 0, oz + b.z], max: [ox + b.x + b.width, Math.min(b.height ?? room.height, room.height), oz + b.z + b.depth] };
}

/** Tramo de un muro que un macizo tapa por estar pegado a él, o `null` si no lo toca. */
export function blockOnWall(room: Room, b: Block, wall: WallSide): [number, number] | null {
  const touching = wall === "north" ? b.z <= 0 : wall === "south" ? b.z + b.depth >= room.depth : wall === "west" ? b.x <= 0 : b.x + b.width >= room.width;
  if (!touching) return null;
  return wall === "north" ? [b.x, b.x + b.width] : wall === "south" ? [room.width - b.x - b.width, room.width - b.x] : wall === "east" ? [b.z, b.z + b.depth] : [room.depth - b.z - b.depth, room.depth - b.z];
}

/** Por qué un macizo no puede quedar así en la habitación, o `undefined` si puede. */
export function blockProblem(room: Room, b: Block, others: Block[]): string | undefined {
  if (b.width < 50 || b.depth < 50) return "Un macizo debe medir al menos 50 mm por lado.";
  if (b.height !== undefined && (b.height < 50 || b.height > room.height)) return `El alto debe estar entre 50 y ${room.height} mm, el alto de la habitación.`;
  if (b.x < 0 || b.z < 0 || b.x + b.width > room.width || b.z + b.depth > room.depth) return `No cabe: ${b.name} iría de ${b.x} a ${b.x + b.width} mm de oeste a este y de ${b.z} a ${b.z + b.depth} mm de norte a sur, y ${room.name} mide ${room.width} x ${room.depth} mm.`;
  if (b.width * b.depth > room.width * room.depth * 0.6) return `${b.name} ocuparía más de la mitad de ${room.name}. Si la habitación es más pequeña, cambia sus medidas.`;
  for (const o of others) {
    if (b.x < o.x + o.width && o.x < b.x + b.width && b.z < o.z + o.depth && o.z < b.z + b.depth) return `${b.name} se cruza con ${o.name}.`;
  }
  const top = b.height ?? room.height;
  for (const wall of ["north", "east", "south", "west"] as WallSide[]) {
    const span = blockOnWall(room, b, wall);
    if (!span) continue;
    for (const o of room.openings) {
      if (o.wall === wall && span[0] < o.offset + o.width && o.offset < span[1] && top > o.sill) return `${b.name} taparía ${o.type === "window" ? "la ventana" : o.type === "door" ? "la puerta" : "el paso"} del ${WALL_NAMES[wall]}. Muévela o quítala primero.`;
    }
  }
  return undefined;
}

function assertBlock(room: Room, b: Block, others: Block[]): void {
  const problem = blockProblem(room, b, others);
  if (problem) throw new Error(problem);
}

export interface BlockInput { name?: string; x: Millimeters; z: Millimeters; width: Millimeters; depth: Millimeters; height?: Millimeters; /** "wall": muro interior suelto. */ kind?: "wall" }

/** Agrega una columna, un buitrón o una esquina cerrada a una habitación. */
export function addBlock(world: World, roomId: string, input: BlockInput): Block {
  const room = getRoom(world, roomId);
  const name = input.name ?? "Columna";
  const blocks = room.blocks ?? [];
  const block: Block = { id: uniqueId(slug(name), blocks.map((b) => b.id)), name, x: Math.round(input.x), z: Math.round(input.z), width: Math.round(input.width), depth: Math.round(input.depth), ...(input.height && input.height < room.height ? { height: Math.round(input.height) } : {}), ...(input.kind === "wall" ? { kind: "wall" as const } : {}) };
  assertBlock(room, block, blocks);
  room.blocks = [...blocks, block];
  return block;
}

/** Mueve o cambia un macizo. Si el resultado no cabe o tapa una abertura, lanza un error y no cambia nada. */
export function updateBlock(world: World, roomId: string, blockId: string, patch: Omit<Partial<BlockInput>, "height"> & { height?: Millimeters | null }): Block {
  const room = getRoom(world, roomId);
  const block = room.blocks?.find((b) => b.id === blockId);
  if (!block) throw new Error(`No existe "${blockId}" en ${room.name}.`);
  const { height, ...rest } = patch;
  const next: Block = { ...block, ...rest };
  if (height === null || (height !== undefined && height >= room.height)) delete next.height;
  else if (height !== undefined) next.height = Math.round(height);
  assertBlock(room, next, room.blocks!.filter((b) => b.id !== blockId));
  // Un muro interior sigue sus reglas: al menos 300 de largo y sin tapar la puerta de la vecina.
  if (next.kind === "wall") {
    if (innerWallLength(next) < 300) throw new Error(`Un muro interior mide al menos 300 mm de largo; este mediría ${innerWallLength(next)}.`);
    const covered = coveredNeighborOpening(world, room, next);
    if (covered) throw new Error(`${next.name} taparía ${OPENING_WORD(covered.o)} del ${WALL_NAMES[covered.wall]} (es de ${getRoom(world, covered.o.ownerRoomId).name}). Muévela o quítala primero.`);
  }
  Object.assign(block, next);
  if (next.height === undefined) delete block.height;
  return block;
}

export function removeBlock(world: World, roomId: string, blockId: string): boolean {
  const room = getRoom(world, roomId);
  const before = room.blocks?.length ?? 0;
  room.blocks = (room.blocks ?? []).filter((b) => b.id !== blockId);
  if (!room.blocks.length) delete room.blocks;
  return before > (room.blocks?.length ?? 0);
}

/** Área de piso libre: el rectángulo menos lo que ocupan los macizos. */
export const roomArea = (room: Pick<Room, "width" | "depth" | "blocks">): number => room.width * room.depth - (room.blocks ?? []).reduce((a, b) => a + b.width * b.depth, 0);

// ---------- Forma del recinto: recortes y contorno ----------

export type RoomShape = "rectangular" | "L" | "T" | "U" | "otra";

const SIDES4: WallSide[] = ["north", "east", "south", "west"];

/** Los muros de la habitación que toca un macizo (su cara pegada a la cara interior del muro). */
export function blockWalls(room: Pick<Room, "width" | "depth">, b: Pick<Block, "x" | "z" | "width" | "depth">): WallSide[] {
  return SIDES4.filter((w) => (w === "north" ? b.z <= 0 : w === "south" ? b.z + b.depth >= room.depth : w === "west" ? b.x <= 0 : b.x + b.width >= room.width));
}

/** Un recorte: un macizo a toda altura pegado al menos a un muro, que no es un muro interior. Es lo que cambia la forma del recinto. */
export function isCutout(room: Pick<Room, "width" | "depth" | "height">, b: Block): boolean {
  return b.kind !== "wall" && (b.height === undefined || b.height >= room.height) && blockWalls(room, b).length > 0;
}

const NEXT_SIDE: Record<WallSide, WallSide> = { north: "east", east: "south", south: "west", west: "north" };
/** Dos muros que forman una esquina. */
const isCorner = (ws: WallSide[]) => ws.length === 2 && (NEXT_SIDE[ws[0]] === ws[1] || NEXT_SIDE[ws[1]] === ws[0]);

/**
 * La forma del recinto según sus recortes (las columnas sueltas, los muros bajos y los muros interiores no cuentan):
 * sin recortes, rectangular; uno en una esquina, L; uno en un solo muro sin tocar las esquinas, U; dos en las dos esquinas de un
 * mismo muro, T. Cualquier otra combinación con recortes: "otra".
 */
export function roomShape(room: Pick<Room, "width" | "depth" | "height" | "blocks">): RoomShape {
  const cuts = (room.blocks ?? []).filter((b) => isCutout(room, b)).map((b) => blockWalls(room, b));
  if (!cuts.length) return "rectangular";
  if (cuts.length === 1) return isCorner(cuts[0]) ? "L" : cuts[0].length === 1 ? "U" : "otra";
  if (cuts.length === 2 && isCorner(cuts[0]) && isCorner(cuts[1])) {
    const shared = cuts[0].filter((w) => cuts[1].includes(w));
    // Las dos esquinas de un mismo muro: comparten ese muro y los otros dos son opuestos. Entre los dos queda piso pegado a ese muro
    // (si se tocan, el recinto no es una T: es un rectángulo más chico o una L escalonada).
    const [a, c] = (room.blocks ?? []).filter((b) => isCutout(room, b));
    const alongX = shared[0] === "north" || shared[0] === "south";
    const [p, q] = alongX ? (a.x < c.x ? [a, c] : [c, a]) : a.z < c.z ? [a, c] : [c, a];
    if (shared.length === 1 && (alongX ? p.x + p.width < q.x : p.z + p.depth < q.z)) return "T";
  }
  return "otra";
}

/** Contorno libre de un recinto: polígono ortogonal en coordenadas de la casa, en sentido horario visto con el norte arriba. */
export interface RoomOutline {
  points: [Millimeters, Millimeters][];
  /** Área encerrada por el contorno, en mm² (las columnas sueltas no se descuentan: son huecos dentro). */
  area: number;
  perimeter: Millimeters;
  /** Pedazos en que los macizos pegados a los muros parten la habitación: 1 si no la parten. */
  pieces: number;
  /** Si la parten, lo dice: el contorno es el del pedazo mayor. */
  note?: string;
}

/**
 * Los pedazos del piso que dejan los macizos pegados al borde (directamente o por otro macizo), del mayor al menor. Cada uno es un
 * polígono ortogonal en coordenadas de la habitación. Los macizos sueltos son huecos dentro de un pedazo y no cuentan.
 */
export function outlinePieces(room: Pick<Room, "width" | "depth" | "blocks">): { points: [number, number][]; area: number; perimeter: number; cells: { x0: number; z0: number; x1: number; z1: number }[] }[] {
  const W = room.width, D = room.depth, blocks = room.blocks ?? [];
  const cut = (vals: number[], max: number) => [...new Set([0, max, ...vals.map((v) => Math.min(max, Math.max(0, v)))])].sort((a, b) => a - b);
  const xs = cut(blocks.flatMap((b) => [b.x, b.x + b.width]), W), zs = cut(blocks.flatMap((b) => [b.z, b.z + b.depth]), D);
  const nx = xs.length - 1, nz = zs.length - 1;
  const solid = (i: number, j: number) => { const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2; return blocks.some((b) => cx > b.x && cx < b.x + b.width && cz > b.z && cz < b.z + b.depth); };
  // Los macizos unidos al borde, como en freePerimeter.
  const outer: boolean[][] = [], queue: [number, number][] = [];
  for (let i = 0; i < nx; i++) { outer.push([]); for (let j = 0; j < nz; j++) outer[i].push(false); }
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) if ((i === 0 || j === 0 || i === nx - 1 || j === nz - 1) && solid(i, j)) { outer[i][j] = true; queue.push([i, j]); }
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && b >= 0 && a < nx && b < nz && !outer[a][b] && solid(a, b)) { outer[a][b] = true; queue.push([a, b]); }
  }
  // Pedazos: lo que no es macizo del borde, unido por sus lados.
  const comp: number[][] = outer.map((col) => col.map(() => -1));
  const pieces: { points: [number, number][]; area: number; perimeter: number; cells: { x0: number; z0: number; x1: number; z1: number }[] }[] = [];
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < nz; j0++) {
    if (outer[i0][j0] || comp[i0][j0] >= 0) continue;
    const id = pieces.length, cells: [number, number][] = [[i0, j0]];
    comp[i0][j0] = id;
    for (let k = 0; k < cells.length; k++) {
      const [i, j] = cells[k];
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) if (a >= 0 && b >= 0 && a < nx && b < nz && !outer[a][b] && comp[a][b] < 0) { comp[a][b] = id; cells.push([a, b]); }
    }
    // El borde: lados de celda que dan a un macizo del borde o afuera, con el piso a la derecha al recorrerlos (horario con el norte arriba).
    const next = new Map<string, [number, number]>(), key = (x: number, z: number) => `${x},${z}`;
    let area = 0, perimeter = 0;
    const inside = (a: number, b: number) => a >= 0 && b >= 0 && a < nx && b < nz && comp[a][b] === id;
    for (const [i, j] of cells) {
      const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
      area += (x1 - x0) * (z1 - z0);
      if (!inside(i, j - 1)) { next.set(key(x0, z0), [x1, z0]); perimeter += x1 - x0; }
      if (!inside(i + 1, j)) { next.set(key(x1, z0), [x1, z1]); perimeter += z1 - z0; }
      if (!inside(i, j + 1)) { next.set(key(x1, z1), [x0, z1]); perimeter += x1 - x0; }
      if (!inside(i - 1, j)) { next.set(key(x0, z1), [x0, z0]); perimeter += z1 - z0; }
    }
    // Arranca en el vértice de más al norte y, entre esos, el de más al oeste: de ahí el borde sale hacia el este.
    const start = [...next.keys()].map((k) => k.split(",").map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
    const loop: [number, number][] = [start];
    for (let p = next.get(key(...start)); p && !(p[0] === start[0] && p[1] === start[1]) && loop.length <= next.size; p = next.get(key(...p))) loop.push(p);
    // Sin vértices en medio de un lado recto.
    const points = loop.filter((p, k) => { const a = loop[(k + loop.length - 1) % loop.length], b = loop[(k + 1) % loop.length]; return !((a[0] === p[0] && p[0] === b[0]) || (a[1] === p[1] && p[1] === b[1])); });
    pieces.push({ points, area, perimeter, cells: cells.map(([i, j]) => ({ x0: xs[i], z0: zs[j], x1: xs[i + 1], z1: zs[j + 1] })) });
  }
  return pieces.sort((a, b) => b.area - a.area);
}

/**
 * El contorno libre del recinto: el rectángulo menos los macizos pegados a los muros (o a otro macizo que lo está), como polígono
 * ortogonal en coordenadas de la casa, en sentido horario y sin vértices repetidos ni en medio de un lado. Si los macizos parten la
 * habitación en pedazos, es el del pedazo mayor y `note` lo dice. Su perímetro es el de `freePerimeter` cuando no la parten.
 */
export function roomOutline(room: Pick<Room, "name" | "origin" | "width" | "depth" | "blocks">): RoomOutline {
  const pieces = outlinePieces(room), [ox, oz] = room.origin, p = pieces[0];
  const out: RoomOutline = { points: p.points.map(([x, z]) => [x + ox, z + oz]), area: p.area, perimeter: p.perimeter, pieces: pieces.length };
  if (pieces.length > 1) out.note = `${room.name} queda partida en ${pieces.length} pedazos; el contorno es el del más grande.`;
  return out;
}

/** "en L", "en U", "en T", "con recortes". */
export const SHAPE_WORDS: Record<Exclude<RoomShape, "rectangular">, string> = { L: "en L", U: "en U", T: "en T", otra: "con recortes" };

/** Rectángulo de un macizo, en mm desde la esquina interior noroeste de su habitación. */
export interface BlockRect { x: Millimeters; z: Millimeters; width: Millimeters; depth: Millimeters }

const roundRect = (r: BlockRect): BlockRect => ({ x: Math.round(r.x), z: Math.round(r.z), width: Math.round(r.width), depth: Math.round(r.depth) });

/** La abertura de la vecina, del otro lado de un muro compartido, que un macizo pegado a ese muro taparía. */
function coveredNeighborOpening(world: World, room: Room, b: Block): { o: EffectiveOpening; wall: WallSide } | undefined {
  const top = b.height ?? room.height;
  for (const wall of SIDES4) {
    const span = blockOnWall(room, b, wall);
    if (!span) continue;
    const o = openingsThrough(world, room, wall).find((x) => x.ownerRoomId !== room.id && span[0] < x.offset + x.width && x.offset < span[1] && top > x.sill);
    if (o) return { o, wall };
  }
  return undefined;
}

/** Un macizo que llega al techo: los muros bajos y los poyos se ven por encima y no parten el piso. */
const reachesCeiling = (room: Pick<Room, "height">, b: Pick<Block, "height">) => b.height === undefined || b.height >= room.height;

/**
 * Los pedazos del piso como se dibujan en el plano: solo cuentan los macizos que llegan al techo (recortes, muros interiores, columnas).
 * Un muro bajo o un poyo no parte el piso. `blocks` reemplaza a los de la habitación.
 */
export function floorPieces(room: Pick<Room, "width" | "depth" | "height" | "blocks">, blocks: Block[] = room.blocks ?? []): ReturnType<typeof outlinePieces> {
  return outlinePieces({ width: room.width, depth: room.depth, blocks: blocks.filter((b) => reachesCeiling(room, b)) });
}

/** Si poner el macizo `b` parte la habitación en más pedazos de los que tenía con `was` (o sin él). */
function splitsRoom(room: Room, b: Block, others: Block[], was?: Block): boolean {
  return floorPieces(room, [...others, b]).length > floorPieces(room, was ? [...others, was] : others).length;
}

/**
 * Por qué no se puede poner un recorte (un macizo a toda altura pegado a un muro, que cambia la forma del recinto) en ese rectángulo,
 * o `undefined` si se puede: las reglas de `blockProblem` (medida, se sale, más del 60 %, encima de otro macizo, tapa una abertura, también
 * la de la vecina del otro lado), que no toque ningún muro, o que deje la habitación en dos pedazos.
 */
export function cutoutProblem(world: World, roomId: string, rect: BlockRect): string | undefined {
  const room = world.rooms.find((r) => r.id === roomId);
  if (!room) return `No existe la habitación "${roomId}".`;
  const b: Block = { id: "recorte-nuevo", name: "El recorte", ...roundRect(rect) };
  const others = room.blocks ?? [];
  const inside = b.x >= 0 && b.z >= 0 && b.x + b.width <= room.width && b.z + b.depth <= room.depth;
  if (b.width >= 50 && b.depth >= 50 && inside && !blockWalls(room, b).length) return "Un recorte va pegado a un muro. Para una columna suelta, dilo con palabras.";
  const problem = blockProblem(room, b, others);
  if (problem) return problem.replace(/^No cabe: El recorte/, "No cabe: el recorte");
  const covered = coveredNeighborOpening(world, room, b);
  if (covered) return `El recorte taparía ${OPENING_WORD(covered.o)} del ${WALL_NAMES[covered.wall]} (es de ${getRoom(world, covered.o.ownerRoomId).name}). Muévela o quítala primero.`;
  if (splitsRoom(room, b, others)) return "Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones.";
  return undefined;
}

/** Pone un recorte (macizo a toda altura llamado "Recorte") si `cutoutProblem` no dice nada; si no, lanza el motivo y no cambia nada. */
export function addCutout(world: World, roomId: string, rect: BlockRect, name = "Recorte"): Block {
  const problem = cutoutProblem(world, roomId, rect);
  if (problem) throw new Error(problem);
  return addBlock(world, roomId, { name, ...roundRect(rect) });
}

/** Un muro interior suelto: su esquina noroeste, su largo, hacia dónde va (x: de oeste a este; z: de norte a sur) y su grosor (100 por defecto). */
export interface InnerWallInput { x: Millimeters; z: Millimeters; length: Millimeters; along: "x" | "z"; thickness?: Millimeters }

/** El rectángulo que ocupa un muro interior. */
export function innerWallRect(w: InnerWallInput): BlockRect {
  const t = Math.round(w.thickness ?? 100), l = Math.round(w.length);
  return { x: Math.round(w.x), z: Math.round(w.z), width: w.along === "x" ? l : t, depth: w.along === "x" ? t : l };
}

/**
 * Por qué no se puede poner un muro interior así, o `undefined` si se puede: más corto que 300 o más delgado que 50, se sale de la
 * habitación, se monta sobre otro macizo o tapa una puerta o una ventana (de esta habitación o de la vecina, del otro lado del muro).
 * Partir la habitación en dos sí se puede: `addInnerWall` lo avisa.
 */
export function innerWallProblem(world: World, roomId: string, w: InnerWallInput): string | undefined {
  const room = world.rooms.find((r) => r.id === roomId);
  if (!room) return `No existe la habitación "${roomId}".`;
  if (!(w.length >= 300)) return `Un muro interior mide al menos 300 mm de largo; este mediría ${Math.max(0, Math.round(w.length || 0))}.`;
  if (!((w.thickness ?? 100) >= 50)) return "Un muro interior tiene al menos 50 mm de grosor.";
  const b: Block = { id: "muro-nuevo", name: "El muro interior", kind: "wall", ...innerWallRect(w) };
  const problem = blockProblem(room, b, room.blocks ?? []);
  if (problem) return problem.replace(/^No cabe: El muro interior/, "No cabe: el muro interior");
  const covered = coveredNeighborOpening(world, room, b);
  if (covered) return `El muro interior taparía ${OPENING_WORD(covered.o)} del ${WALL_NAMES[covered.wall]} (es de ${getRoom(world, covered.o.ownerRoomId).name}). Muévela o quítala primero.`;
  return undefined;
}

/** Pone un muro interior suelto (un macizo delgado a toda altura). `splits` dice si deja la habitación partida en dos. */
export function addInnerWall(world: World, roomId: string, w: InnerWallInput, name = "Muro interior"): { block: Block; splits: boolean } {
  const problem = innerWallProblem(world, roomId, w);
  if (problem) throw new Error(problem);
  const room = getRoom(world, roomId);
  const before = floorPieces(room).length;
  const block = addBlock(world, roomId, { name, kind: "wall", ...innerWallRect(w) });
  return { block, splits: floorPieces(room).length > before };
}

/** "Este muro parte Sala en dos. …" */
export const splitWallNote = (room: Pick<Room, "name">) => `Este muro parte ${room.name} en dos. Si son dos cuartos, conviene dibujarlos como dos habitaciones para que cada uno tenga sus puertas y su piso.`;

/** Largo de un muro interior: su lado mayor. */
export const innerWallLength = (b: Pick<Block, "width" | "depth">) => Math.max(b.width, b.depth);

/**
 * Por qué no se puede llevar el macizo `blockId` al rectángulo `rect` (arrastrándolo o estirándolo en el plano), o `undefined` si se puede.
 * Son las mismas reglas que al crearlo: las de `blockProblem`; que no tape una abertura de la vecina por el muro compartido; un muro
 * interior, que mida al menos 300 de largo; y lo demás que llega al techo, que no parta la habitación en más pedazos de los que ya tenía.
 */
export function blockEditProblem(world: World, roomId: string, blockId: string, rect: BlockRect): string | undefined {
  const room = getRoom(world, roomId), was = room.blocks?.find((b) => b.id === blockId);
  if (!was) return `No existe "${blockId}" en ${room.name}.`;
  const b: Block = { ...was, ...roundRect(rect) }, others = (room.blocks ?? []).filter((k) => k.id !== blockId);
  if (b.kind === "wall" && innerWallLength(b) < 300) return `Un muro interior mide al menos 300 mm de largo; este mediría ${innerWallLength(b)}.`;
  const problem = blockProblem(room, b, others);
  if (problem) return problem;
  const covered = coveredNeighborOpening(world, room, b);
  if (covered) return `${b.name} taparía ${OPENING_WORD(covered.o)} del ${WALL_NAMES[covered.wall]} (es de ${getRoom(world, covered.o.ownerRoomId).name}). Muévela o quítala primero.`;
  if (b.kind !== "wall" && reachesCeiling(room, b) && splitsRoom(room, b, others, was)) return "Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones.";
  return undefined;
}

/** Giro alrededor de Y que lleva el frente del mueble hacia el interior de la habitación. */
export const WALL_ROTATION: Record<WallSide, 0 | 90 | 180 | 270> = { north: 0, west: 90, south: 180, east: 270 };

const rot = (deg: number, x: number, z: number): [number, number] => {
  const r = (deg * Math.PI) / 180;
  const c = Math.round(Math.cos(r)), s = Math.round(Math.sin(r));
  return [x * c + z * s, -x * s + z * c];
};

/** Posición en el mundo del origen local del mueble (esquina inferior izquierda trasera) y su giro. */
export function itemTransform(room: Room, item: Pick<PlacedItem, "wall" | "offset" | "elevation" | "gap">): { position: [number, number, number]; rotationY: 0 | 90 | 180 | 270 } {
  const [ox, oz] = room.origin;
  const { wall, offset, elevation } = item;
  const gap = item.gap ?? 0;
  const position: [number, number, number] =
    wall === "north" ? [ox + offset, elevation, oz + gap] :
    wall === "south" ? [ox + room.width - offset, elevation, oz + room.depth - gap] :
    wall === "east" ? [ox + room.width - gap, elevation, oz + offset] :
    [ox + gap, elevation, oz + room.depth - offset];
  return { position, rotationY: WALL_ROTATION[wall] };
}

function boxFromPoints(pts: [number, number, number][]): AABB {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], p[i]); max[i] = Math.max(max[i], p[i]); }
  return { min, max };
}

function boxCorners(b: AABB): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push([x, y, z]);
  return out;
}

/** Lleva una caja del sistema del mueble al del mundo. */
export function localToWorld(box: AABB, t: { position: [number, number, number]; rotationY: number }): AABB {
  return boxFromPoints(boxCorners(box).map(([x, y, z]) => { const [rx, rz] = rot(t.rotationY, x, z); return [t.position[0] + rx, t.position[1] + y, t.position[2] + rz]; }));
}

/** Lleva una caja del mundo al sistema del mueble. */
export function worldToLocal(box: AABB, t: { position: [number, number, number]; rotationY: number }): AABB {
  return boxFromPoints(boxCorners(box).map(([x, y, z]) => { const [rx, rz] = rot(-t.rotationY, x - t.position[0], z - t.position[2]); return [rx, y - t.position[1], rz]; }));
}

/** Caja de cada muro en el mundo (maciza, sin descontar aberturas). */
export function wallBoxes(room: Room): Record<WallSide, AABB> {
  const [ox, oz] = room.origin;
  const { width: W, depth: D, height: H, wallThickness: t } = room;
  return {
    north: { min: [ox - t.west, 0, oz - t.north], max: [ox + W + t.east, H, oz] },
    south: { min: [ox - t.west, 0, oz + D], max: [ox + W + t.east, H, oz + D + t.south] },
    west: { min: [ox - t.west, 0, oz], max: [ox, H, oz + D] },
    east: { min: [ox + W, 0, oz], max: [ox + W + t.east, H, oz + D] },
  };
}

export function itemModel(item: Pick<PlacedItem, "kind" | "params" | "frame" | "name" | "appliance">): FurnitureModel {
  if (item.kind === "appliance") return applianceModel(item);
  if (item.kind === "frame") {
    const { width, height, depth } = item.params;
    return generateFrame({ width, height, depth, type: "table", ...item.frame, name: item.name });
  }
  return generateCabinet({ ...item.params, name: item.name });
}

/** Fondo total del mueble cerrado: puertas y frentes de cajón van por fuera de la caja. */
// El vuelo de una cubierta no cuenta: solo existe arriba, y contarlo haría chocar las puertas del módulo vecino con aire.
export const frontDepth = (p: CabinetParams): Millimeters => p.depth + ((p.doors ?? 0) > 0 || (p.drawers ?? 0) > 0 ? (p.boardThickness ?? 18) : 0);

/** Cuánto mide la habitación desde un muro hasta el de enfrente. */
export const roomSpan = (room: Room, wall: WallSide): Millimeters => (wall === "north" || wall === "south" ? room.depth : room.width);

/** Volumen cerrado del mueble (incluye el espesor de las puertas) en el mundo. */
export function itemBox(room: Room, item: PlacedItem): AABB {
  const p = item.params;
  return localToWorld({ min: [0, 0, 0], max: [p.width, p.height, frontDepth(p)] }, itemTransform(room, item));
}

/** Comprueba que el mueble cabe a lo largo de su muro, en altura y hacia el interior del cuarto. */
function assertFits(room: Room, it: Pick<PlacedItem, "wall" | "offset" | "elevation" | "gap" | "params">): void {
  const len = wallLength(room, it.wall), gap = it.gap ?? 0;
  if (it.offset < 0 || it.offset + it.params.width > len) throw new Error(`No cabe: ocuparía de ${it.offset} a ${it.offset + it.params.width} mm y el ${WALL_NAMES[it.wall]} mide ${len} mm.`);
  if (it.elevation < 0 || it.elevation + it.params.height > room.height) throw new Error(`No cabe en altura: llegaría a ${it.elevation + it.params.height} mm y la habitación mide ${room.height} mm.`);
  const reach = gap + frontDepth(it.params);
  if (gap < 0 || reach > roomSpan(room, it.wall)) throw new Error(`No cabe: separado ${gap} mm del ${WALL_NAMES[it.wall]} llegaría a ${reach} mm y el cuarto mide ${roomSpan(room, it.wall)} mm en ese sentido.`);
}

// ---------- Colocar y consultar ----------

export interface PlaceInput {
  roomId: string;
  wall: WallSide;
  offset: Millimeters;
  elevation?: Millimeters;
  /** Separación del muro, para muebles sueltos en el cuarto. */
  gap?: Millimeters;
  name?: string;
  params: CabinetParams;
  /** Si viene, se coloca una estructura de tubo en vez de un mueble de tablero. */
  frame?: FrameOptions;
  /** Si viene, se coloca un electrodoméstico: un volumen con sus medidas, que no se fabrica. */
  appliance?: { type: string };
}

/** Coloca un mueble de tablero o, con `frame`, una estructura de tubo, con la espalda contra un muro. */
export function placeCabinet(world: World, input: PlaceInput): PlacedItem {
  const room = getRoom(world, input.roomId);
  const elevation = input.elevation ?? 0;
  assertFits(room, { wall: input.wall, offset: input.offset, elevation, gap: input.gap, params: input.params });
  const kind = input.appliance ? "appliance" : input.frame ? "frame" : "cabinet";
  const name = input.name ?? (input.appliance ? APPLIANCES[input.appliance.type]?.label ?? "Electrodoméstico" : input.frame ? (input.frame.type === "shelving" ? "Estantería de tubo" : "Mesa de tubo") : `Gabinete ${input.params.width}`);
  itemModel({ kind, params: input.params, frame: input.frame, name, appliance: input.appliance }); // valida medidas
  const item: PlacedItem = { id: uniqueId(slug(name), world.items.map((i) => i.id)), name, roomId: room.id, kind, params: input.params, ...(input.frame ? { frame: input.frame } : {}), ...(input.appliance ? { appliance: input.appliance } : {}), wall: input.wall, offset: input.offset, elevation, ...(input.gap ? { gap: input.gap } : {}) };
  world.items.push(item);
  return item;
}

export interface ItemPatch {
  name?: string;
  wall?: WallSide;
  offset?: Millimeters;
  elevation?: Millimeters;
  /** Separación del muro; 0 lo pega al muro. */
  gap?: Millimeters;
  params?: Partial<CabinetParams>;
  frame?: Partial<FrameOptions>;
}

/** Modifica un mueble ya colocado. Valida que siga cabiendo; si no, lanza un error y no cambia nada. */
export function updateItem(world: World, itemId: string, patch: ItemPatch): PlacedItem {
  const item = world.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`No existe el mueble "${itemId}".`);
  const room = getRoom(world, item.roomId);
  const { frame: framePatch, params: paramsPatch, ...rest } = patch;
  const frame: FrameOptions | undefined = item.frame || framePatch ? { type: "table", ...item.frame, ...framePatch } : undefined;
  let next: PlacedItem = { ...item, ...rest, params: { ...item.params, ...paramsPatch }, ...(frame ? { frame } : {}) };
  assertFits(room, next);
  try {
    itemModel(next); // valida que el resultado se pueda construir
  } catch (e) {
    // Con las medidas nuevas, un calado o una unión del mesón pueden quedar fuera de sitio: se quitan los que ya no caben, y el resto queda.
    const fitted = refitCountertop(next);
    if (!fitted) throw e;
    next = fitted;
  }
  Object.assign(item, next);
  if (!item.gap) delete item.gap;
  return item;
}

/** El mueble con los calados y las uniones de su mesón que todavía caben; undefined si lo que no se puede construir es otra cosa. */
function refitCountertop(next: PlacedItem): PlacedItem | undefined {
  const c = next.params.countertop;
  if (!c?.cutouts?.length && !c?.joints?.length) return undefined;
  const { cutouts, joints, ...bare } = c;
  const withTop = (top: CountertopOptions): PlacedItem => ({ ...next, params: { ...next.params, countertop: top } });
  const ok = (top: CountertopOptions) => { try { itemModel(withTop(top)); return true; } catch { return false; } };
  if (!ok(bare)) return undefined;
  const keep = (cutouts ?? []).filter((k) => ok({ ...bare, cutouts: [k] }));
  const tries: CountertopOptions[] = [{ ...bare, ...(keep.length ? { cutouts: keep } : {}), ...(joints ? { joints } : {}) }, { ...bare, ...(keep.length ? { cutouts: keep } : {}) }];
  return withTop(tries.find(ok) ?? bare);
}

/** Sentido de giro a la derecha visto desde arriba: el frente pasa de mirar al sur a mirar al oeste, y así. */
const CLOCKWISE: Record<WallSide, WallSide> = { north: "east", east: "south", south: "west", west: "north" };

/** Centro de la huella del mueble, visto desde un muro: a cuánto queda a lo largo del muro y a cuánto de él. */
function centerFrom(room: Room, wall: WallSide, cx: number, cz: number): { along: number; away: number } {
  const [ox, oz] = room.origin;
  switch (wall) {
    case "north": return { along: cx - ox, away: cz - oz };
    case "south": return { along: ox + room.width - cx, away: oz + room.depth - cz };
    case "east": return { along: cz - oz, away: ox + room.width - cx };
    case "west": return { along: oz + room.depth - cz, away: cx - ox };
  }
}

/**
 * Gira el mueble cuartos de vuelta a la derecha sin moverlo de sitio: conserva el centro de su huella.
 * Si girado se sale del cuarto, se corre lo justo para caber; si ni así cabe, lanza un error y no cambia nada.
 */
export function rotateItem(world: World, itemId: string, quarterTurns = 1): PlacedItem {
  const item = world.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`No existe el mueble "${itemId}".`);
  const room = getRoom(world, item.roomId);
  const box = itemBox(room, item);
  const cx = (box.min[0] + box.max[0]) / 2, cz = (box.min[2] + box.max[2]) / 2;
  let wall = item.wall;
  for (let i = 0; i < (((quarterTurns % 4) + 4) % 4); i++) wall = CLOCKWISE[wall];
  const w = item.params.width, f = frontDepth(item.params);
  if (w > wallLength(room, wall) || f > roomSpan(room, wall)) throw new Error(`${item.name} no cabe girado: mide ${w} x ${f} mm y el cuarto ${wallLength(room, wall)} x ${roomSpan(room, wall)} mm en ese sentido.`);
  const c = centerFrom(room, wall, cx, cz);
  const clamp = (v: number, max: number) => Math.round(Math.min(Math.max(v, 0), max));
  return updateItem(world, itemId, { wall, offset: clamp(c.along - w / 2, wallLength(room, wall) - w), gap: clamp(c.away - f / 2, roomSpan(room, wall) - f) });
}

export function updateOpening(world: World, roomId: string, openingId: string, patch: Partial<Omit<Opening, "id" | "wall">>): Opening {
  const room = getRoom(world, roomId);
  const opening = room.openings.find((o) => o.id === openingId);
  if (!opening) throw new Error(`No existe la abertura "${openingId}" en ${room.name}.`);
  const next = { ...opening, ...patch };
  const len = wallLength(room, next.wall);
  if (next.offset < 0 || next.offset + next.width > len) throw new Error(`No cabe: ocuparía de ${next.offset} a ${next.offset + next.width} mm y el ${WALL_NAMES[next.wall]} mide ${len} mm.`);
  if (next.sill < 0 || next.sill + next.height > room.height) throw new Error("La abertura supera la altura de la habitación.");
  const side = doorSideProblem(next);
  if (side) throw new Error(side);
  Object.assign(opening, next);
  // Sin valor vuelve a lo de siempre: bisagra a la izquierda, hacia dentro.
  if (opening.hinge === undefined) delete opening.hinge;
  if (opening.swing === undefined) delete opening.swing;
  return opening;
}

export function removeOpening(world: World, roomId: string, openingId: string): boolean {
  const room = getRoom(world, roomId);
  const n = room.openings.length;
  room.openings = room.openings.filter((o) => o.id !== openingId);
  return room.openings.length < n;
}

export interface RoomPatch {
  name?: string;
  width?: Millimeters;
  depth?: Millimeters;
  height?: Millimeters;
  wallThickness?: Partial<Record<WallSide, Millimeters>>;
}

/** Cambia medidas de una habitación. Rechaza el cambio si una abertura o un mueble dejaría de caber. */
export function updateRoom(world: World, roomId: string, patch: RoomPatch): Room {
  const room = getRoom(world, roomId);
  const next: Room = { ...room, ...patch, wallThickness: { ...room.wallThickness, ...patch.wallThickness } };
  if (next.width < 500 || next.depth < 500 || next.height < 1800) throw new Error("Medidas demasiado pequeñas para una habitación.");
  for (const o of next.openings) {
    if (o.offset + o.width > wallLength(next, o.wall) || o.sill + o.height > next.height) throw new Error(`Con esas medidas ya no cabe la abertura ${o.id} del ${WALL_NAMES[o.wall]}. Muévela o quítala primero.`);
  }
  for (const i of world.items.filter((x) => x.roomId === room.id)) {
    if (i.offset + i.params.width > wallLength(next, i.wall) || i.elevation + i.params.height > next.height) throw new Error(`Con esas medidas ya no cabe ${i.name}. Muévelo o cámbialo primero.`);
  }
  for (const b of next.blocks ?? []) {
    if (b.x + b.width > next.width || b.z + b.depth > next.depth) throw new Error(`Con esas medidas ya no cabe ${b.name}. Muévela o quítala primero.`);
  }
  Object.assign(room, next);
  return room;
}

// ---------- Mover un muro ----------

/**
 * Todas las habitaciones con las que se comparte un muro, con el mismo criterio de `adjacentWall`
 * (que devuelve solo la primera): caras separadas por el grosor del muro y al menos 100 mm en común.
 */
export function wallNeighbors(world: World, room: Room, wall: WallSide): { room: Room; wall: WallSide }[] {
  const mine = wallFace(room, wall);
  const outward = wall === "north" || wall === "west" ? -1 : 1;
  const out: { room: Room; wall: WallSide }[] = [];
  for (const other of world.rooms) {
    if (other.id === room.id) continue;
    const theirs = wallFace(other, OPPOSITE[wall]);
    const thickness = room.wallThickness[wall] + other.wallThickness[OPPOSITE[wall]];
    if (thickness <= 0 || Math.abs((theirs.at - mine.at) * outward - thickness) > 5) continue;
    if (Math.min(mine.to, theirs.to) - Math.max(mine.from, theirs.from) < 100) continue;
    out.push({ room: other, wall: OPPOSITE[wall] });
  }
  return out;
}

/** El muro cuyas distancias se miden desde el extremo que toca a cada muro: al correr ese muro, cambian. */
const MEASURED_FROM: Record<WallSide, WallSide> = { north: "east", south: "west", east: "south", west: "north" };

/**
 * Corre la cara interior de un muro `d` mm hacia afuera (negativo, hacia adentro). Lo que va en ese muro
 * (aberturas, puntos y muebles pegados) se va con él; lo demás se queda en su sitio de la casa: cambian las
 * medidas que se toman desde ese lado, y la separación de los muebles sueltos de ese muro.
 */
function shiftFace(world: World, room: Room, wall: WallSide, d: number): void {
  if (wall === "north") { room.origin[1] -= d; room.depth += d; }
  else if (wall === "south") room.depth += d;
  else if (wall === "west") { room.origin[0] -= d; room.width += d; }
  else room.width += d;
  if (wall === "north" || wall === "west") {
    const axis = wall === "north" ? "z" : "x";
    for (const b of room.blocks ?? []) b[axis] += d;
    for (const p of room.points ?? []) if (p.kind === "light" && p[axis] !== undefined) p[axis] = p[axis]! + d;
  }
  const rebased = MEASURED_FROM[wall];
  for (const o of room.openings) if (o.wall === rebased) o.offset += d;
  for (const p of room.points ?? []) if (p.kind !== "light" && p.wall === rebased && p.offset !== undefined) p.offset += d;
  for (const i of world.items) {
    if (i.roomId !== room.id) continue;
    if (i.wall === rebased) i.offset += d;
    if (i.wall === wall && i.gap) i.gap += d;
  }
}

interface MoveProblem { reason: string; fix?: string }
interface MoveContext { roomId: string; wall: WallSide; nb?: { roomId: string; wall: WallSide } }
interface MoveFacts {
  /** Problemas de cada cosa: si después aparece uno que antes no estaba, el muro no se corre. */
  problems: Map<string, MoveProblem>;
  /** Cantidades que no pueden crecer: habitaciones montadas y tramos de muro sin muro. */
  amounts: Map<string, { value: number; problem: MoveProblem }>;
  /** Cosas que no se pueden perder: las vecinas, y las puertas de una vecina que dan a una habitación. */
  kept: Map<string, MoveProblem>;
}

const OPENING_WORD = (o: Pick<Opening, "type">) => (o.type === "window" ? "la ventana" : o.type === "door" ? "la puerta" : "el paso");
/** "muévela" o "muévelo", según lo que haya que mover. */
const moveIt = (feminine: boolean) => (feminine ? "muévela antes" : "muévelo antes");
const openingFix = (o: Pick<Opening, "type">) => moveIt(o.type !== "pass");
const blockFix = (b: Pick<Block, "name">) => moveIt(/a$/i.test(b.name.split(/\s/)[0]));
const pointFix = (p: Pick<ElectricPoint, "kind">) => moveIt(p.kind === "light" || p.kind === "outlet");
const firstSentence = (s: string) => s.replace(/\.(\s.*)?$/s, "");

function footprint(r: Room): [number, number, number, number] {
  const [ox, oz] = r.origin, t = r.wallThickness;
  return [ox - t.west, oz - t.north, ox + r.width + t.east, oz + r.depth + t.south];
}

/** Lo que importa revisar antes y después de correr un muro. */
function moveFacts(world: World, ctx: MoveContext): MoveFacts {
  const problems = new Map<string, MoveProblem>(), amounts = new Map<string, { value: number; problem: MoveProblem }>(), kept = new Map<string, MoveProblem>();
  const moved = WALL_NAMES[ctx.wall];
  const where = (r: Room) => (r.id === ctx.roomId ? "" : ` de ${r.name}`);
  const withWall = (r: Room, i: PlacedItem) => i.gap === undefined && ((r.id === ctx.roomId && i.wall === ctx.wall) || (r.id === ctx.nb?.roomId && i.wall === ctx.nb.wall));
  for (const r of world.rooms) {
    const [ox, oz] = r.origin;
    if (r.width < 500 || r.depth < 500) problems.set(`size:${r.id}`, { reason: r.width > 0 && r.depth > 0 ? `Así ${r.name} quedaría de ${r.width} x ${r.depth} mm, y lo mínimo son 500 mm por lado` : `Así ${r.name} se quedaría sin espacio, y lo mínimo son 500 mm por lado` });
    const items = world.items.filter((i) => i.roomId === r.id);
    const boxes = new Map(items.map((i) => [i.id, itemBox(r, i)]));
    for (const i of items) {
      const b = boxes.get(i.id)!;
      const inside = b.min[0] >= ox - 0.5 && b.max[0] <= ox + r.width + 0.5 && b.min[2] >= oz - 0.5 && b.max[2] <= oz + r.depth + 0.5;
      if (!inside || (i.gap !== undefined && i.gap <= 0)) {
        problems.set(`item:${i.id}`, withWall(r, i)
          ? { reason: `Así ${i.name} no cabría en ${r.name}, que quedaría de ${roomSpan(r, i.wall)} mm desde ese muro, y el mueble mide ${frontDepth(i.params)} mm de fondo`, fix: "muévelo antes" }
          : { reason: `Así el ${moved} quedaría cruzando ${i.name}${where(r)}`, fix: "muévelo antes" });
      }
    }
    for (let a = 0; a < items.length; a++) for (let c = a + 1; c < items.length; c++) {
      if (overlaps(boxes.get(items[a].id)!, boxes.get(items[c].id)!, 1) && !housed(items[a], items[c]) && !housed(items[c], items[a])) problems.set(`overlap:${items[a].id}:${items[c].id}`, { reason: `Así ${items[a].name} y ${items[c].name} quedarían encimados`, fix: "mueve uno antes" });
    }
    for (const i of items) {
      const box = boxes.get(i.id)!;
      for (const b of r.blocks ?? []) if (overlaps(box, blockBox(r, b), 1)) problems.set(`hits:${i.id}:${b.id}`, { reason: `Así ${i.name} se metería en ${b.name}`, fix: "muévelo antes" });
      for (const w of ["north", "south", "west", "east"] as WallSide[]) {
        const away = distanceToWall(r, w, box);
        if (away > 50) continue;
        const [s0, s1] = spanOnWall(r, w, box);
        for (const o of effectiveOpenings(world, r, w)) {
          if (o.type === "window" || s1 <= o.offset || s0 >= o.offset + o.width) continue;
          if (!(box.max[1] > o.sill && box.min[1] < o.sill + o.height)) continue;
          problems.set(`door:${r.id}:${i.id}:${w}:${o.ownerRoomId}:${o.id}`, { reason: `Así ${i.name} taparía ${OPENING_WORD(o)} del ${WALL_NAMES[w]}${where(r)}`, fix: "muévelo antes" });
        }
      }
    }
    for (const o of r.openings) {
      if (o.offset < 0 || o.offset + o.width > wallLength(r, o.wall)) problems.set(`opening:${r.id}:${o.id}`, { reason: `Así el ${moved} quedaría cruzando ${OPENING_WORD(o)} del ${WALL_NAMES[o.wall]}${where(r)}`, fix: openingFix(o) });
    }
    for (const b of r.blocks ?? []) {
      const problem = blockProblem(r, b, (r.blocks ?? []).filter((x) => x.id !== b.id));
      if (!problem) continue;
      const outside = b.x < 0 || b.z < 0 || b.x + b.width > r.width || b.z + b.depth > r.depth;
      problems.set(`block:${r.id}:${b.id}`, outside ? { reason: `Así el ${moved} quedaría cruzando ${b.name}${where(r)}`, fix: blockFix(b) }
        : b.width * b.depth > r.width * r.depth * 0.6 ? { reason: `Así ${b.name} ocuparía más de la mitad de ${r.name}` }
        : { reason: `Así ${firstSentence(problem)}`, fix: blockFix(b) });
    }
    for (const p of r.points ?? []) {
      const problem = pointProblem(world, r, p);
      if (!problem) continue;
      const crossed = p.kind === "light" ? (p.x ?? 0) < 0 || (p.z ?? 0) < 0 || (p.x ?? 0) > r.width || (p.z ?? 0) > r.depth : (p.offset ?? 0) < 50 || (p.offset ?? 0) > wallLength(r, p.wall!) - 50;
      problems.set(`point:${r.id}:${p.id}`, crossed ? { reason: `Así el ${moved} quedaría cruzando ${p.name}${where(r)}`, fix: pointFix(p) } : { reason: `Así ${p.name}${where(r)} quedaría mal (${firstSentence(problem).replace(/^./, (c) => c.toLowerCase())})`, fix: pointFix(p) });
    }
    for (const w of ["north", "east", "south", "west"] as WallSide[]) {
      const face = wallFace(r, w);
      const neighbors = wallNeighbors(world, r, w);
      for (const n of neighbors) {
        kept.set(`adj:${r.id}:${w}:${n.room.id}`, { reason: `Así ${r.name} y ${n.room.name} dejarían de compartir el ${WALL_NAMES[w]}` });
        // Juntar dos habitaciones tampoco: sus muros pasarían a ser uno, y correrlo de vuelta ya movería a las dos.
        const [first, second] = n.room.id === ctx.roomId ? [n.room, r] : [r, n.room];
        problems.set(`touch:${[r.id, n.room.id].sort().join(":")}`, { reason: `Así ${first.name} y ${second.name} quedarían pegadas y su muro pasaría a ser uno solo` });
        // Las aberturas que la vecina guarda en ese muro: cuáles dan a esta habitación, y si alguna queda cortada.
        const nFace = wallFace(n.room, n.wall), nLen = wallLength(n.room, n.wall), reversed = n.wall === "south" || n.wall === "west";
        for (const o of n.room.openings) {
          if (o.wall !== n.wall) continue;
          const from = reversed ? nFace.from + nLen - o.offset - o.width : nFace.from + o.offset, to = from + o.width;
          if (Math.min(to, face.to) - Math.max(from, face.from) <= 0) continue;
          kept.set(`sees:${r.id}:${w}:${n.room.id}:${o.id}`, { reason: `Así ${OPENING_WORD(o)} de ${n.room.name} ya no daría a ${r.name}`, fix: openingFix(o) });
          if (from < face.from || to > face.to) problems.set(`cut:${r.id}:${w}:${n.room.id}:${o.id}`, { reason: `Así el ${moved} quedaría cruzando ${OPENING_WORD(o)} de ${n.room.name}`, fix: openingFix(o) });
        }
      }
      // Un muro de grosor 0 es el de la vecina: el tramo que ella no cubre queda sin muro.
      if (r.wallThickness[w] > 0) continue;
      const covers: [number, number][] = [];
      const outward = w === "north" || w === "west" ? -1 : 1;
      for (const o of world.rooms) {
        if (o.id === r.id) continue;
        const t = o.wallThickness[OPPOSITE[w]];
        if (t <= 0 || Math.abs((wallFace(o, OPPOSITE[w]).at - face.at) * outward - t) > 5) continue;
        const [x0, z0, x1, z1] = footprint(o);
        covers.push(w === "north" || w === "south" ? [x0, x1] : [z0, z1]);
      }
      covers.sort((a, b) => a[0] - b[0]);
      let covered = 0, cursor = face.from;
      for (const [a, b] of covers) {
        const s = Math.max(a, cursor), e = Math.min(b, face.to);
        if (e > s) { covered += e - s; cursor = e; }
      }
      const bare = face.to - face.from - covered;
      if (bare > 0) amounts.set(`bare:${r.id}:${w}`, { value: bare, problem: { reason: `Así parte del ${WALL_NAMES[w]} de ${r.name} quedaría sin muro, porque ese muro es de la habitación vecina y no llega hasta allá` } });
    }
  }
  for (let a = 0; a < world.rooms.length; a++) for (let c = a + 1; c < world.rooms.length; c++) {
    const A = footprint(world.rooms[a]), C = footprint(world.rooms[c]);
    const area = Math.max(0, Math.min(A[2], C[2]) - Math.max(A[0], C[0])) * Math.max(0, Math.min(A[3], C[3]) - Math.max(A[1], C[1]));
    if (area > 0) amounts.set(`rooms:${world.rooms[a].id}:${world.rooms[c].id}`, { value: area, problem: { reason: `Así ${world.rooms[a].id === ctx.roomId || world.rooms[a].id === ctx.nb?.roomId ? `${world.rooms[a].name} se montaría sobre ${world.rooms[c].name}` : `${world.rooms[c].name} se montaría sobre ${world.rooms[a].name}`}` } });
  }
  return { problems, amounts, kept };
}

/** Lo que empeora de `before` a `after`, en orden. */
function newProblems(before: MoveFacts, after: MoveFacts): (MoveProblem & { key: string })[] {
  const out: (MoveProblem & { key: string })[] = [];
  for (const [key, p] of after.problems) if (!before.problems.has(key)) out.push({ ...p, key });
  for (const [key, p] of before.kept) if (!after.kept.has(key)) out.push({ ...p, key });
  for (const [key, a] of after.amounts) if (a.value > (before.amounts.get(key)?.value ?? 0) + 0.5) out.push({ ...a.problem, key });
  return out;
}

export interface WallMove {
  room: Room;
  wall: WallSide;
  /** Lo que se corrió la cara interior, en mm: positivo hacia afuera. */
  delta: Millimeters;
  /** La habitación que comparte ese muro, que se achica o se agranda lo mismo. */
  neighbor?: { room: Room; wall: WallSide };
}

/**
 * Corre la cara interior de un muro `delta` mm hacia afuera (positivo agranda la habitación, negativo la achica).
 * Nada de la casa se mueve, salvo lo que va en ese muro: sus aberturas, sus puntos y los muebles pegados a él.
 * Un muro compartido se corre para las dos habitaciones. Si algo deja de caber, choca o se monta, lanza un error
 * con el motivo y hasta dónde sí se puede correr, y no cambia nada.
 */
/** Lo común a `moveWall` y `maxWallMove`: el muro, su vecina y cómo correrlo en una copia. Rechaza un muro que da a dos habitaciones. */
function wallMoveSetup(world: World, roomId: string, wall: WallSide, delta: Millimeters) {
  const room = getRoom(world, roomId);
  if (!WALL_NAMES[wall]) throw new Error(`No existe el muro "${wall}": usa north, east, south o west.`);
  if (!Number.isFinite(delta)) throw new Error("Dime cuántos milímetros correr el muro.");
  const many = (r: Room, w: WallSide, ns: { room: Room }[]) => `No se puede correr: el ${WALL_NAMES[w]} de ${r.name} da a ${ns.length} habitaciones (${ns.map((n) => n.room.name).join(" y ")}). Por ahora solo se corre un muro que da a una sola.`;
  const ns = wallNeighbors(world, room, wall);
  if (ns.length > 1) throw new Error(many(room, wall, ns));
  const nb = ns[0];
  if (nb) {
    const back = wallNeighbors(world, nb.room, nb.wall);
    if (back.length > 1) throw new Error(many(nb.room, nb.wall, back));
  }
  const ctx: MoveContext = { roomId: room.id, wall, ...(nb ? { nb: { roomId: nb.room.id, wall: nb.wall } } : {}) };
  const apply = (w: World, dd: number) => {
    shiftFace(w, getRoom(w, room.id), wall, dd);
    if (nb) shiftFace(w, getRoom(w, nb.room.id), nb.wall, -dd);
  };
  return { room, nb, ctx, apply, d: Math.round(delta) };
}

export function moveWall(world: World, roomId: string, wall: WallSide, delta: Millimeters): WallMove {
  const { room, nb, ctx, apply, d } = wallMoveSetup(world, roomId, wall, delta);
  const result: WallMove = { room, wall, delta: d, ...(nb ? { neighbor: nb } : {}) };
  if (d === 0) return result;
  const limit = wallMoveSearch(world, ctx, apply, d);
  if (limit) {
    const { found, first, lo } = limit;
    // Con las medidas de lo que se pidió, si ese mismo motivo ya aparecía ahí.
    const dir = d > 0 ? "afuera" : "adentro", p = found.find((x) => x.key === first[0].key) ?? first[0];
    throw new Error(lo > 0 ? `${p.reason}: ${p.fix ? `${p.fix} o ` : ""}corre el muro hasta ${lo} mm hacia ${dir}.` : `${p.reason}: ${p.fix ?? `el muro no se puede correr hacia ${dir}`}.`);
  }
  apply(world, d);
  return result;
}

/**
 * Si correr `d` empeora algo, lo que empeora y hasta dónde sí se puede (`lo`, en mm, hacia el mismo lado):
 * la medida más grande que no empeora nada. `first` es el motivo que aparece justo después: el que de verdad la limita.
 */
function wallMoveSearch(world: World, ctx: MoveContext, apply: (w: World, dd: number) => void, d: number): { found: (MoveProblem & { key: string })[]; first: (MoveProblem & { key: string })[]; lo: number } | null {
  const before = moveFacts(world, ctx);
  const trial = (dd: number) => { const copy = JSON.parse(JSON.stringify(world)) as World; apply(copy, dd); return newProblems(before, moveFacts(copy, ctx)); };
  const found = trial(d);
  if (!found.length) return null;
  let lo = 0, hi = Math.abs(d), first = found;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2), at = trial(Math.sign(d) * mid); if (at.length) { hi = mid; first = at; } else lo = mid; }
  return { found, first, lo };
}

/**
 * Lo más que se puede correr un muro hacia el lado de `delta`, sin pasar de `delta`: `delta` si cabe entero, y si no
 * la medida más grande que no empeora nada (0 si no se puede nada). No cambia el mundo. Lanza el mismo error que
 * `moveWall` si el muro no se puede correr de ninguna forma (por ejemplo, si da a dos habitaciones).
 */
export function maxWallMove(world: World, roomId: string, wall: WallSide, delta: Millimeters): Millimeters {
  const { ctx, apply, d } = wallMoveSetup(world, roomId, wall, delta);
  if (d === 0) return 0;
  const limit = wallMoveSearch(world, ctx, apply, d);
  return limit ? Math.sign(d) * limit.lo : d;
}

/** "Muro este corrido 300 mm hacia afuera: Cocina queda de 4300 x 3000; Baño queda de 1200 x 2200." */
export function describeWallMove(m: WallMove): string {
  const size = (r: Room) => `${r.name} queda de ${r.width} x ${r.depth}`;
  const name = WALL_NAMES[m.wall].charAt(0).toUpperCase() + WALL_NAMES[m.wall].slice(1);
  if (!m.delta) return `${name} sin cambios: ${size(m.room)}${m.neighbor ? `; ${size(m.neighbor.room)}` : ""}.`;
  return `${name} corrido ${Math.abs(m.delta)} mm hacia ${m.delta > 0 ? "afuera" : "adentro"}: ${size(m.room)}${m.neighbor ? `; ${size(m.neighbor.room)}` : ""}.`;
}

// ---------- Trasladar una habitación entera ----------

export interface RoomMoveOptions {
  /** Mueve también todas las habitaciones unidas a ella por muros compartidos (y las unidas a esas). */
  withNeighbors?: boolean;
  /** Mueve toda la casa. */
  all?: boolean;
}

export interface RoomMove {
  /** Las habitaciones que se movieron, en el orden del mundo. */
  rooms: Room[];
  dx: Millimeters;
  dz: Millimeters;
  /** Se movió toda la casa. */
  whole: boolean;
}

/** Las habitaciones que se mueven: la de `roomId` sola o, con vecinas, todo su grupo unido por muros compartidos. */
export function roomGroup(world: World, roomId: string, withNeighbors = false, all = false): Room[] {
  const start = getRoom(world, roomId);
  if (all) return [...world.rooms];
  if (!withNeighbors) return [start];
  const seen = new Set([start.id]), queue = [start];
  while (queue.length) {
    const r = queue.pop()!;
    for (const w of SIDES4) for (const n of wallNeighbors(world, r, w)) if (!seen.has(n.room.id)) { seen.add(n.room.id); queue.push(n.room); }
  }
  return world.rooms.filter((r) => seen.has(r.id));
}

/** Lo que hay que conservar al trasladar habitaciones: cómo se apoyan unas en otras, sus puertas compartidas, y que no se monten. */
interface RoomFacts {
  /**
   * "A:muro:B": A y B se tocan por ese muro y uno de los dos lados mide 0 (uno se apoya en el muro del otro), con lo que sobra o falta
   * entre sus caras además del grosor del muro (0 si están justas). Para seguir apoyada, eso no puede cambiar.
   */
  contacts: Map<string, number>;
  /** Puertas de una vecina que dan a esta habitación por un muro compartido: "A:muro:B:abertura". */
  sees: Set<string>;
  /** Las que quedan a medias: una parte da a la habitación y otra no. */
  cut: Set<string>;
  /** Lo que queda sin muro de cada muro de grosor 0. */
  bare: Map<string, number>;
  /** Área en que se montan dos huellas con sus muros. */
  overlap: Map<string, number>;
}

function roomFacts(world: World): RoomFacts {
  const f: RoomFacts = { contacts: new Map(), sees: new Set(), cut: new Set(), bare: new Map(), overlap: new Map() };
  for (const r of world.rooms) for (const w of SIDES4) {
    const face = wallFace(r, w);
    for (const n of wallNeighbors(world, r, w)) {
      // Solo un muro de verdad compartido (uno de los dos lados mide 0) ata a las dos: dos muros propios espalda con espalda se separan.
      if (r.wallThickness[w] > 0 && n.room.wallThickness[n.wall] > 0) continue;
      const outward = w === "north" || w === "west" ? -1 : 1;
      f.contacts.set(`${r.id}:${w}:${n.room.id}`, (wallFace(n.room, n.wall).at - face.at) * outward - r.wallThickness[w] - n.room.wallThickness[n.wall]);
      const nFace = wallFace(n.room, n.wall), nLen = wallLength(n.room, n.wall), reversed = n.wall === "south" || n.wall === "west";
      for (const o of n.room.openings) {
        if (o.wall !== n.wall) continue;
        const from = reversed ? nFace.from + nLen - o.offset - o.width : nFace.from + o.offset, to = from + o.width;
        if (Math.min(to, face.to) - Math.max(from, face.from) <= 0) continue;
        f.sees.add(`${r.id}:${w}:${n.room.id}:${o.id}`);
        if (from < face.from || to > face.to) f.cut.add(`${r.id}:${w}:${n.room.id}:${o.id}`);
      }
    }
    if (r.wallThickness[w] > 0) continue;
    const covers: [number, number][] = [];
    const outward = w === "north" || w === "west" ? -1 : 1;
    for (const o of world.rooms) {
      if (o.id === r.id) continue;
      const t = o.wallThickness[OPPOSITE[w]];
      if (t <= 0 || Math.abs((wallFace(o, OPPOSITE[w]).at - face.at) * outward - t) > 5) continue;
      const [x0, z0, x1, z1] = footprint(o);
      covers.push(w === "north" || w === "south" ? [x0, x1] : [z0, z1]);
    }
    covers.sort((a, b) => a[0] - b[0]);
    let covered = 0, cursor = face.from;
    for (const [a, b] of covers) { const s = Math.max(a, cursor), e = Math.min(b, face.to); if (e > s) { covered += e - s; cursor = e; } }
    f.bare.set(`${r.id}:${w}`, face.to - face.from - covered);
  }
  for (let a = 0; a < world.rooms.length; a++) for (let c = a + 1; c < world.rooms.length; c++) {
    const A = footprint(world.rooms[a]), C = footprint(world.rooms[c]);
    const area = Math.max(0, Math.min(A[2], C[2]) - Math.max(A[0], C[0])) * Math.max(0, Math.min(A[3], C[3]) - Math.max(A[1], C[1]));
    if (area > 0) f.overlap.set(`${world.rooms[a].id}:${world.rooms[c].id}`, area);
  }
  return f;
}

type RoomMoveIssue =
  | { kind: "contact"; room: Room; wall: WallSide; other: Room }
  | { kind: "bare"; room: Room; wall: WallSide }
  | { kind: "overlap"; room: Room; other: Room; inside: boolean }
  | { kind: "door"; owner: Room; into: Room; wall: WallSide; cut: boolean; gained?: boolean; opening: Pick<Opening, "type"> };

/** Lo que empeora de `before` a `after` (el mundo ya trasladado), visto desde las habitaciones que se mueven. */
function roomMoveIssues(before: RoomFacts, after: World, moved: Set<string>): RoomMoveIssue[] {
  const f = roomFacts(after), out: RoomMoveIssue[] = [];
  const room = (id: string) => getRoom(after, id);
  // Cada contacto se cuenta desde la habitación que se mueve: "Baño comparte su muro oeste con Cocina".
  for (const [k, gap] of before.contacts) {
    const now = f.contacts.get(k);
    if (now !== undefined && Math.abs(now - gap) <= 0.5) continue;
    const [a, w, b] = k.split(":") as [string, WallSide, string];
    if (moved.has(a) && !moved.has(b)) out.push({ kind: "contact", room: room(a), wall: w, other: room(b) });
  }
  // Lo que queda sin muro de un muro de grosor 0 también es despegarse: se cuenta desde la habitación que se mueve y su vecina de antes.
  for (const [k, v] of f.bare) {
    if (v <= (before.bare.get(k) ?? 0) + 0.5) continue;
    const [a, w] = k.split(":") as [string, WallSide];
    const was = [...before.contacts.keys()].map((c) => c.split(":") as [string, WallSide, string]).find(([x, y, z]) => (moved.has(a) ? x === a && y === w && !moved.has(z) : moved.has(x) && y === OPPOSITE[w] && z === a));
    out.push(was ? { kind: "contact", room: room(was[0]), wall: was[1], other: room(was[2]) } : { kind: "bare", room: room(a), wall: w });
  }
  for (const [k, v] of f.overlap) {
    if (v <= (before.overlap.get(k) ?? 0) + 0.5) continue;
    const [a, c] = k.split(":"), [m, o] = moved.has(a) ? [room(a), room(c)] : [room(c), room(a)];
    const inside = Math.min(m.origin[0] + m.width, o.origin[0] + o.width) - Math.max(m.origin[0], o.origin[0]) > 0 && Math.min(m.origin[1] + m.depth, o.origin[1] + o.depth) - Math.max(m.origin[1], o.origin[1]) > 0;
    out.push({ kind: "overlap", room: m, other: o, inside });
  }
  const door = (k: string, cut: boolean, gained = false): RoomMoveIssue => {
    const [a, w, b, id] = k.split(":") as [string, WallSide, string, string];
    return { kind: "door", owner: room(b), into: room(a), wall: OPPOSITE[w], cut, ...(gained ? { gained } : {}), opening: room(b).openings.find((o) => o.id === id) ?? { type: "door" } };
  };
  // Lo que da de una a otra por un muro compartido no cambia: ni deja de dar, ni queda a medias, ni pasa a dar (así siempre se puede volver).
  for (const k of before.sees) if (!f.sees.has(k)) out.push(door(k, false));
  for (const k of f.cut) if (!before.cut.has(k)) out.push(door(k, true));
  for (const k of f.sees) if (!before.sees.has(k) && !f.cut.has(k)) out.push(door(k, false, true));
  // Primero lo que despega, luego lo que se monta, y al final las puertas.
  const order = { contact: 0, bare: 1, overlap: 2, door: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

function shiftRooms(world: World, ids: Set<string>, dx: number, dz: number): void {
  for (const r of world.rooms) if (ids.has(r.id)) r.origin = [r.origin[0] + dx, r.origin[1] + dz];
}

const DIR_WORD = { x: ["oeste", "este"], z: ["norte", "sur"] } as const;
/** "500 mm al este y 200 mm al sur". */
export function moveWords(dx: number, dz: number): string {
  const parts = [dx ? `${Math.abs(dx)} mm al ${DIR_WORD.x[dx > 0 ? 1 : 0]}` : "", dz ? `${Math.abs(dz)} mm al ${DIR_WORD.z[dz > 0 ? 1 : 0]}` : ""].filter(Boolean);
  return parts.join(" y ") || "0 mm";
}

/** Prepara un traslado: el grupo que se mueve, lo de antes y cómo probar una medida en una copia. */
function roomMoveSetup(world: World, roomId: string, opts: RoomMoveOptions) {
  const group = roomGroup(world, roomId, opts.withNeighbors, opts.all);
  const ids = new Set(group.map((r) => r.id));
  const before = roomFacts(world);
  // Se prueba en el mismo mundo y se devuelve a su sitio: solo cambian los orígenes.
  const trial = (dx: number, dz: number) => {
    if (!dx && !dz) return [];
    shiftRooms(world, ids, dx, dz);
    try { return roomMoveIssues(before, world, ids); } finally { shiftRooms(world, ids, -dx, -dz); }
  };
  // El largo de la casa en cada eje, para no buscar más allá.
  const fps = world.rooms.map(footprint);
  const span = Math.max(...fps.map((f) => f[2]), 0) - Math.min(...fps.map((f) => f[0]), 0) + Math.max(...fps.map((f) => f[3]), 0) - Math.min(...fps.map((f) => f[1]), 0);
  // Las caras de las huellas: un traslado que deja una cara del grupo justo sobre la de otra habitación queda pegado, aunque no caiga en la rejilla.
  const mine = world.rooms.filter((r) => ids.has(r.id)).map(footprint), theirs = world.rooms.filter((r) => !ids.has(r.id)).map(footprint);
  const faces = (fs: number[][], axis: "x" | "z") => fs.flatMap((f) => (axis === "x" ? [f[0], f[2]] : [f[1], f[3]]));
  const flush = (axis: "x" | "z", d: number) => faces(mine, axis).some((e) => faces(theirs, axis).includes(e + d));
  return { group, ids, trial: Object.assign(trial, { flush }), span };
}

type Trial = ((dx: number, dz: number) => RoomMoveIssue[]) & { flush?: (axis: "x" | "z", d: number) => boolean };

/** Lo más lejos que se puede ir hacia (dx, dz), en la misma dirección, sin que nada empeore: la fracción en mm del eje mayor. */
function furthest(trial: Trial, dx: number, dz: number): { dx: number; dz: number; next: RoomMoveIssue[] } {
  const L = Math.max(Math.abs(dx), Math.abs(dz));
  const at = (k: number): [number, number] => [Math.round((dx * k) / L), Math.round((dz * k) / L)];
  const full = trial(dx, dz);
  if (!full.length) return { dx, dz, next: [] };
  // Primero a pasos (lo que sigue a un tramo que no cabe puede volver a caber, más allá de otra habitación), luego a 1 mm.
  const step = Math.max(10, Math.ceil(L / 64));
  let lo = 0, hi = L, next = full;
  for (let k = step; k < L; k += step) { const found = trial(...at(k)); if (found.length) { hi = k; next = found; break; } lo = k; }
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2), found = trial(...at(mid)); if (found.length) { hi = mid; next = found; } else lo = mid; }
  const [rx, rz] = at(lo);
  // Cada 10 mm, como al arrastrar: lo que no queda pegado a la cara de otra habitación se recoge a la rejilla, si ahí también cabe.
  const grid = (v: number, axis: "x" | "z") => (v % 10 === 0 || trial.flush?.(axis, v) ? v : Math.trunc(v / 10) * 10);
  const gx = grid(rx, "x"), gz = grid(rz, "z");
  if ((gx !== rx || gz !== rz) && !trial(gx, gz).length) return { dx: gx, dz: gz, next };
  return { dx: rx, dz: rz, next };
}

/** "puedes correrla a lo largo de ese muro hasta 500 mm al sur o 150 mm al norte" según hacia dónde se pidió. */
function alongText(trial: Trial, wall: WallSide, dx: number, dz: number, span: number): string {
  const axis = wall === "east" || wall === "west" ? "z" : "x", asked = axis === "x" ? Math.sign(dx) : Math.sign(dz);
  // Más allá del largo de la casa no se apoya en nada.
  const far = span + 1000;
  const reach = (s: number) => { const r = furthest(trial, axis === "x" ? s * far : 0, axis === "z" ? s * far : 0); return Math.abs(axis === "x" ? r.dx : r.dz); };
  const parts: string[] = [];
  for (const s of asked ? [asked] : [1, -1]) { const m = reach(s); if (m > 0) parts.push(`${m} mm al ${DIR_WORD[axis][s > 0 ? 1 : 0]}`); }
  return parts.join(" o ");
}

function roomMoveMessage(trial: Trial, issue: RoomMoveIssue, max: { dx: number; dz: number }, dx: number, dz: number, alone: boolean, span: number): string {
  const upTo = max.dx || max.dz ? `: puedes moverla hasta ${moveWords(max.dx, max.dz)}` : "";
  switch (issue.kind) {
    case "contact": case "bare": {
      const other = issue.kind === "contact" ? issue.other : undefined;
      const head = other ? `${issue.room.name} comparte su ${WALL_NAMES[issue.wall]} con ${other.name}` : `Así parte del ${WALL_NAMES[issue.wall]} de ${issue.room.name} quedaría sin muro, porque ese muro es de la habitación vecina`;
      const along = alongText(trial, issue.wall, dx, dz, span);
      const neighbors = alone ? ', o di "muévela con sus vecinas"' : "";
      if (!along) return other ? `${head} y no se puede mover${alone ? ' sola sin despegarse: di "muévela con sus vecinas"' : " sin despegarse"}.` : `${head}.`;
      return `${head}. Para moverla${alone ? " sola" : ""}, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta ${along}${neighbors}.`;
    }
    case "overlap": return `Así ${issue.room.name} se montaría sobre ${issue.inside ? "" : "los muros de "}${issue.other.name}${upTo}.`;
    case "door": return `Así ${OPENING_WORD(issue.opening)} del ${WALL_NAMES[issue.wall]} de ${issue.owner.name} ${issue.cut ? `daría solo en parte a ${issue.into.name}` : issue.gained ? `pasaría a dar a ${issue.into.name}` : `ya no daría a ${issue.into.name}`}${upTo}.`;
  }
}

/**
 * Traslada una habitación entera `dx` mm al este y `dz` mm al sur (negativos, al oeste y al norte), con todo lo que tiene dentro:
 * muebles, aberturas, macizos, puntos, luces y piso van con ella porque se miden desde su esquina. Con `withNeighbors` se mueve todo el
 * grupo unido por muros compartidos. Rechaza, sin cambiar nada y diciendo hasta dónde sí se puede, si la huella con sus muros se monta
 * sobre la de otra habitación, si deja de apoyarse en la vecina (o la vecina en ella) por un muro de grosor 0 o deja parte de ese muro
 * sin cubrir, o si una puerta compartida deja de dar entera a la otra habitación. A lo largo del muro compartido sí se corre.
 */
export function moveRoom(world: World, roomId: string, dx: Millimeters, dz: Millimeters, opts: RoomMoveOptions = {}): RoomMove {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) throw new Error("Dime cuántos milímetros mover la habitación.");
  const room = getRoom(world, roomId);
  const ddx = Math.round(dx), ddz = Math.round(dz);
  const { group, ids, trial, span } = roomMoveSetup(world, room.id, opts);
  const result = (): RoomMove => ({ rooms: world.rooms.filter((r) => ids.has(r.id)), dx: ddx, dz: ddz, whole: ids.size === world.rooms.length });
  if (!ddx && !ddz) return result();
  const found = trial(ddx, ddz);
  if (found.length) {
    const max = furthest(trial, ddx, ddz);
    throw new Error(roomMoveMessage(trial, max.next[0] ?? found[0], max, ddx, ddz, group.length === 1, span));
  }
  shiftRooms(world, ids, ddx, ddz);
  return result();
}

/**
 * Para arrastrar: el traslado posible más cercano a (dx, dz), sin cambiar el mundo. Si no cabe entero, prueba lo más que cabe en esa
 * dirección y a lo largo de cada eje (así una habitación pegada se corre a lo largo de su muro), y `problem` dice por qué no cupo.
 */
export function roomMoveLimit(world: World, roomId: string, dx: Millimeters, dz: Millimeters, opts: RoomMoveOptions = {}): { dx: Millimeters; dz: Millimeters; problem?: string } {
  const ddx = Math.round(dx), ddz = Math.round(dz);
  const { group, trial, span } = roomMoveSetup(world, getRoom(world, roomId).id, opts);
  const found = trial(ddx, ddz);
  if (!found.length) return { dx: ddx, dz: ddz };
  const full = furthest(trial, ddx, ddz);
  const options = [full, ...(ddx && ddz ? [furthest(trial, ddx, 0), furthest(trial, 0, ddz)] : [])];
  const best = options.sort((a, b) => Math.hypot(a.dx - ddx, a.dz - ddz) - Math.hypot(b.dx - ddx, b.dz - ddz))[0];
  return { dx: best.dx, dz: best.dz, problem: roomMoveMessage(trial, full.next[0] ?? found[0], full, ddx, ddz, group.length === 1, span) };
}

/** "Baño se movió 500 mm al sur." · "Sala y Baño se movieron 500 mm al este." · "Toda la casa se movió 1000 mm al oeste." */
export function describeRoomMove(m: RoomMove): string {
  const words = moveWords(m.dx, m.dz);
  if (m.whole && m.rooms.length > 1) return `Toda la casa se movió ${words}.`;
  const names = m.rooms.map((r) => r.name);
  const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : names[0];
  return `${who} se ${names.length > 1 ? "movieron" : "movió"} ${words}.`;
}

export function removeItem(world: World, itemId: string): boolean {
  const n = world.items.length;
  world.items = world.items.filter((i) => i.id !== itemId);
  return world.items.length < n;
}

export interface WallRun {
  wall: WallSide;
  from: Millimeters;
  to: Millimeters;
  length: Millimeters;
}

/** Proyección de una caja del mundo sobre un muro, en la coordenada "offset" de ese muro. */
export function spanOnWall(room: Room, wall: WallSide, box: AABB): [number, number] {
  const [ox, oz] = room.origin;
  switch (wall) {
    case "north": return [box.min[0] - ox, box.max[0] - ox];
    case "south": return [ox + room.width - box.max[0], ox + room.width - box.min[0]];
    case "east": return [box.min[2] - oz, box.max[2] - oz];
    case "west": return [oz + room.depth - box.max[2], oz + room.depth - box.min[2]];
  }
}

/** Distancia de una caja a la cara interior del muro. */
export function distanceToWall(room: Room, wall: WallSide, box: AABB): number {
  const [ox, oz] = room.origin;
  switch (wall) {
    case "north": return box.min[2] - oz;
    case "south": return oz + room.depth - box.max[2];
    case "east": return ox + room.width - box.max[0];
    case "west": return box.min[0] - ox;
  }
}

/**
 * Tramos libres de cada muro para un mueble que ocupa desde `elevation` hasta `elevation + height`:
 * descuenta puertas y pasos, ventanas que el mueble taparía, y muebles ya colocados junto a ese muro.
 */
export function freeWallRuns(world: World, roomId: string, opts: { height?: Millimeters; elevation?: Millimeters; minLength?: Millimeters; swingDepth?: Millimeters } = {}): WallRun[] {
  const room = getRoom(world, roomId);
  const elevation = opts.elevation ?? 0;
  const top = elevation + (opts.height ?? 900);
  const runs: WallRun[] = [];
  // Con `swingDepth` (el fondo del mueble que se piensa poner), lo que barre una puerta en esa franja junto al muro tampoco está libre.
  const sweeps = opts.swingDepth ? doorSweeps(world).filter((s) => s.into === room.id && s.top > elevation) : [];
  for (const wall of ["north", "east", "south", "west"] as WallSide[]) {
    const len = wallLength(room, wall);
    const blocked: [number, number][] = [];
    for (const o of effectiveOpenings(world, room, wall)) {
      const blocks = o.type !== "window" ? elevation < o.sill + o.height : top > o.sill && elevation < o.sill + o.height;
      if (blocks) blocked.push([o.offset, o.offset + o.width]);
    }
    for (const b of room.blocks ?? []) {
      const span = blockOnWall(room, b, wall);
      if (span && (b.height ?? room.height) > elevation) blocked.push(span);
    }
    for (const sw of sweeps) {
      const span = sweepOnWall(room, wall, sw, opts.swingDepth!);
      if (span) blocked.push(span);
    }
    for (const item of world.items) {
      if (item.roomId !== room.id) continue;
      const box = itemBox(room, item);
      if (distanceToWall(room, wall, box) > 50) continue;
      if (box.max[1] <= elevation || box.min[1] >= top) continue;
      blocked.push(spanOnWall(room, wall, box));
    }
    blocked.sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    for (const [a, b] of blocked) {
      if (a > cursor) runs.push({ wall, from: cursor, to: Math.min(a, len), length: Math.min(a, len) - cursor });
      cursor = Math.max(cursor, b);
    }
    if (cursor < len) runs.push({ wall, from: cursor, to: len, length: len - cursor });
  }
  return runs.filter((r) => r.length >= (opts.minLength ?? 1));
}

/** Tramo de un muro (en su medida "desde la izquierda") que barre una puerta dentro de la franja de `depth` mm junto a él; `null` si no la toca. */
export function sweepOnWall(room: Room, wall: WallSide, s: DoorSweep, depth: Millimeters): [number, number] | null {
  const [ox, oz] = room.origin, alongX = wall === "north" || wall === "south";
  const strip: [number, number, number, number] =
    wall === "north" ? [ox, oz, ox + room.width, oz + depth] : wall === "south" ? [ox, oz + room.depth - depth, ox + room.width, oz + room.depth]
      : wall === "west" ? [ox, oz, ox + depth, oz + room.depth] : [ox + room.width - depth, oz, ox + room.width, oz + room.depth];
  const q = sweepBounds(s);
  // Eje a lo largo del muro (u) y eje hacia dentro (v), en coordenadas del mundo.
  const [su0, sv0, su1, sv1] = alongX ? strip : [strip[1], strip[0], strip[3], strip[2]];
  const [qu0, qv0, qu1, qv1] = alongX ? q : [q[1], q[0], q[3], q[2]];
  const [cu, cv] = alongX ? s.center : [s.center[1], s.center[0]];
  const v0 = Math.max(sv0, qv0), v1 = Math.min(sv1, qv1);
  if (v1 - v0 <= 0.5) return null;
  const dv = Math.max(v0 - cv, 0, cv - v1);
  if (dv >= s.radius - 0.5) return null;
  const reach = Math.sqrt(s.radius * s.radius - dv * dv);
  const u0 = Math.max(su0, qu0, cu - reach), u1 = Math.min(su1, qu1, cu + reach);
  if (u1 - u0 <= 0.5) return null;
  const box: AABB = alongX ? { min: [u0, 0, v0], max: [u1, 0, v1] } : { min: [v0, 0, u0], max: [v1, 0, u1] };
  const [a, b] = spanOnWall(room, wall, box);
  return [Math.floor(a), Math.ceil(b)];
}

// ---------- Revisión del mundo ----------

export interface WorldIssue {
  level: "error" | "warning" | "tip";
  code: string;
  itemId?: string;
  roomId?: string;
  /** En `door-swing`: la puerta o las puertas de las que habla, cada una con la habitación que la guarda. */
  doors?: { roomId: string; openingId: string }[];
  message: string;
}

/** Revisa todo el mundo: solapes entre muebles, aberturas tapadas, colisiones al abrir y reglas de cada mueble. */
/** Ancho mínimo para pasar junto a un mueble, y hueco tan angosto que ya no cuenta como paso. */
const MIN_PASSAGE = 600, DEAD_GAP = 150;

/** Un electrodoméstico metido en un mueble abierto y vacío, entre sus costados, su piso y su techo, está empotrado: no es un solape. */
export function housed(a: PlacedItem, c: PlacedItem): boolean {
  if (a.kind !== "appliance" || c.kind !== "cabinet" || a.wall !== c.wall || (a.gap ?? 0) !== (c.gap ?? 0)) return false;
  const p = c.params;
  if ((p.doors ?? 0) || (p.drawers ?? 0) || (p.shelves ?? 0) || (p.dividers ?? 0) || p.hangingBar) return false;
  const t = p.boardThickness ?? 18, top = counterThickness(p);
  return a.offset >= c.offset + t && a.offset + a.params.width <= c.offset + p.width - t
    && a.elevation >= c.elevation + (p.plinthHeight ?? 0) + t && a.elevation + a.params.height <= c.elevation + p.height - top - t
    && a.params.depth <= p.depth;
}

export function checkWorld(world: World): WorldIssue[] {
  const issues: WorldIssue[] = [];
  const conflicts = swingConflicts(world);
  for (const room of world.rooms) {
    const items = world.items.filter((i) => i.roomId === room.id);
    const walls = wallBoxes(room);
    // Un muro compartido no tiene grosor de este lado: el obstáculo real es el muro de la vecina.
    const solidWall = (w: WallSide): AABB => {
      if (room.wallThickness[w] > 0) return walls[w];
      const adj = adjacentWall(world, room, w);
      return adj ? wallBoxes(adj.room)[adj.wall] : walls[w];
    };
    const boxes = new Map(items.map((i) => [i.id, itemBox(room, i)]));
    const solids = (room.blocks ?? []).map((b) => ({ block: b, box: blockBox(room, b) }));

    for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
      if (overlaps(boxes.get(items[a].id)!, boxes.get(items[b].id)!, 1) && !housed(items[a], items[b]) && !housed(items[b], items[a])) {
        issues.push({ level: "error", code: "items-overlap", itemId: items[a].id, roomId: room.id, message: `${items[a].name} y ${items[b].name} se solapan en ${room.name}.` });
      }
    }

    issues.push(...electricalIssues(world, room));
    issues.push(...applianceIssues(world, room));

    for (const item of items) {
      const box = boxes.get(item.id)!;
      for (const s of solids) {
        if (overlaps(box, s.box, 1)) issues.push({ level: "error", code: "hits-block", itemId: item.id, roomId: room.id, message: `${item.name} se mete en ${s.block.name} en ${room.name}.` });
      }
      const free = (item.gap ?? 0) > 50;
      // Se mira cada muro, no solo el del mueble: uno suelto, o uno en esquina, también puede quedar frente a una puerta.
      for (const w of Object.keys(walls) as WallSide[]) {
        const away = distanceToWall(room, w, box);
        const [s0, s1] = spanOnWall(room, w, box);
        for (const o of effectiveOpenings(world, room, w)) {
          if (s1 <= o.offset || s0 >= o.offset + o.width) continue;
          const vertical = box.max[1] > o.sill && box.min[1] < o.sill + o.height;
          if (!vertical) continue;
          const what = o.type === "window" ? "la ventana" : o.type === "door" ? "la puerta" : "el paso";
          if (away <= 50) {
            issues.push({ level: o.type === "window" ? "warning" : "error", code: o.type === "window" ? "blocks-window" : "blocks-door", itemId: item.id, roomId: room.id, message: `${item.name} tapa ${what} del ${WALL_NAMES[o.wall]} en ${room.name}.` });
          } else if (o.type !== "window" && away < MIN_PASSAGE + 300) {
            issues.push({ level: "warning", code: "door-clearance", itemId: item.id, roomId: room.id, message: `${item.name} deja solo ${Math.round(away)} mm frente a ${what} del ${WALL_NAMES[o.wall]} en ${room.name}. Para entrar cómodo hacen falta ${MIN_PASSAGE + 300} mm.` });
          }
        }
        // Un mueble suelto deja pasillos a su alrededor: si son muy angostos no se puede pasar.
        if (free && away >= DEAD_GAP && away < MIN_PASSAGE) {
          issues.push({ level: "warning", code: "tight-passage", itemId: item.id, roomId: room.id, message: `Entre ${item.name} y el ${WALL_NAMES[w]} queda un paso de ${Math.round(away)} mm. Lo mínimo para pasar son ${MIN_PASSAGE} mm y lo cómodo 800.` });
        }
      }
      if (free) {
        for (const s of solids) {
          const b = s.box;
          if (box.max[1] <= b.min[1] || b.max[1] <= box.min[1]) continue;
          const sepX = Math.max(box.min[0] - b.max[0], b.min[0] - box.max[0]), sepZ = Math.max(box.min[2] - b.max[2], b.min[2] - box.max[2]);
          const between = sepX < 0 && sepZ >= 0 ? sepZ : sepZ < 0 && sepX >= 0 ? sepX : -1;
          if (between >= DEAD_GAP && between < MIN_PASSAGE) issues.push({ level: "warning", code: "tight-passage", itemId: item.id, roomId: room.id, message: `Entre ${item.name} y ${s.block.name} queda un paso de ${Math.round(between)} mm. Lo mínimo para pasar son ${MIN_PASSAGE} mm y lo cómodo 800.` });
        }
        for (const other of items) {
          if (other.id === item.id || ((other.gap ?? 0) > 50 && other.id < item.id)) continue;
          const b = boxes.get(other.id)!;
          if (box.max[1] <= b.min[1] || b.max[1] <= box.min[1]) continue;
          const sepX = Math.max(box.min[0] - b.max[0], b.min[0] - box.max[0]), sepZ = Math.max(box.min[2] - b.max[2], b.min[2] - box.max[2]);
          // Solo cuenta si están frente a frente: se cruzan en un eje y los separa el otro.
          const between = sepX < 0 && sepZ >= 0 ? sepZ : sepZ < 0 && sepX >= 0 ? sepX : -1;
          // Tres muebles sueltos en fila, a la misma distancia del mismo muro (los de una isla): si el de en medio ocupa el hueco entre los otros dos, ahí no hay paso.
          const row = (c: PlacedItem) => c.wall === item.wall && c.gap === item.gap;
          const gapBox: AABB = { min: [Math.max(box.min[0], b.min[0]) - (sepX >= 0 ? sepX : 0), Math.max(box.min[1], b.min[1]), Math.max(box.min[2], b.min[2]) - (sepZ >= 0 ? sepZ : 0)], max: [Math.min(box.max[0], b.max[0]) + (sepX >= 0 ? sepX : 0), Math.min(box.max[1], b.max[1]), Math.min(box.max[2], b.max[2]) + (sepZ >= 0 ? sepZ : 0)] };
          const filled = between >= DEAD_GAP && between < MIN_PASSAGE && row(other) && items.some((c) => c.id !== item.id && c.id !== other.id && row(c) && overlaps(boxes.get(c.id)!, gapBox, 1));
          if (!filled && between >= DEAD_GAP && between < MIN_PASSAGE) issues.push({ level: "warning", code: "tight-passage", itemId: item.id, roomId: room.id, message: `Entre ${item.name} y ${other.name} queda un paso de ${Math.round(between)} mm. Lo mínimo para pasar son ${MIN_PASSAGE} mm y lo cómodo 800.` });
        }
      }

      const t = itemTransform(room, item);
      const obstacles: Obstacle[] = [
        ...(Object.keys(walls) as WallSide[]).map((w) => ({ id: `wall-${w}`, name: WALL_NAMES[w], box: worldToLocal(solidWall(w), t) })),
        ...items.filter((o) => o.id !== item.id).map((o) => ({ id: o.id, name: o.name, box: worldToLocal(boxes.get(o.id)!, t) })),
        ...solids.map((s) => ({ id: `block-${s.block.id}`, name: s.block.name, box: worldToLocal(s.box, t) })),
      ];
      const model = itemModel(item);
      for (const c of checkMotionCollisions(model, obstacles) as Collision[]) {
        issues.push({ level: "warning", code: "motion-collision", itemId: item.id, roomId: room.id, message: `${item.name}: ${c.message}` });
      }
      // Un electrodoméstico no se fabrica: no aplican las reglas de carpintería.
      for (const i of (item.kind === "appliance" ? [] : validateFurniture(model)) as Issue[]) {
        if (i.level === "tip") continue;
        issues.push({ level: i.level, code: i.code, itemId: item.id, roomId: room.id, message: `${item.name}: ${i.message}` });
      }
    }

    // Lo que queda donde abre una puerta: un aviso por cada par mueble-puerta, macizo-puerta o puerta-puerta.
    for (const c of conflicts.filter((x) => x.roomId === room.id)) {
      const door = swingDoorName(room, c.sweep);
      const doors = [c.sweep, ...(c.other ? [c.other] : [])].map((s) => ({ roomId: s.roomId, openingId: s.openingId }));
      if (c.item) issues.push({ level: "warning", code: "door-swing", itemId: c.item.id, roomId: room.id, doors, message: `${c.item.name} queda donde abre ${door}: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera, hazla corrediza o mueve ${c.item.kind === "appliance" ? "el electrodoméstico" : "el mueble"}.` });
      else if (c.block) issues.push({ level: "warning", code: "door-swing", roomId: room.id, doors, message: `${c.block.name} queda donde abre ${door}: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera o hazla corrediza.` });
      else if (c.other) issues.push({ level: "warning", code: "door-swing", roomId: room.id, doors, message: c.sweep.intoWall === c.other.intoWall ? `Dos puertas del ${WALL_NAMES[c.sweep.intoWall]} de ${room.name} chocan al abrir.` : `La puerta del ${WALL_NAMES[c.sweep.intoWall]} y la del ${WALL_NAMES[c.other.intoWall]} de ${room.name} chocan al abrir.` });
    }
  }
  return issues;
}

// ---------- Para cotizar y para la IA ----------

/** Une todos los muebles en un solo modelo para cotizar tableros y herrajes de forma consolidada. */
export function mergedModel(world: World, itemIds?: string[]): FurnitureModel {
  const items = world.items.filter((i) => !itemIds || itemIds.includes(i.id));
  const hardware = new Map<string, HardwareItem>();
  const merged: FurnitureModel = { id: slug(world.name), name: world.name, dims: { width: 0, height: 0, depth: 0 }, joinery: "minifix", panels: [], hardware: [], materials: [] };
  for (const item of items) {
    const m = itemModel(item);
    for (const p of m.panels) merged.panels.push({ ...p, id: `${item.id}/${p.id}`, name: `${item.name} · ${p.name}`, placement: undefined, instances: undefined, motion: undefined });
    for (const b of m.bars ?? []) (merged.bars ??= []).push({ ...b, id: `${item.id}/${b.id}`, name: `${item.name} · ${b.name}` });
    for (const h of m.hardware) {
      const cur = hardware.get(h.id);
      if (cur) cur.qty += h.qty; else hardware.set(h.id, { ...h });
    }
    for (const mat of m.materials) if (!merged.materials.some((x) => x.id === mat.id)) merged.materials.push(mat);
  }
  merged.hardware = [...hardware.values()];
  return merged;
}

/** Hacia dónde mira el frente de un mueble que da la espalda a cada muro. */
const FACING: Record<WallSide, string> = { north: "sur", south: "norte", east: "oeste", west: "este" };
const m2 = (a: number, b: number) => ((a * b) / 1e6).toFixed(1).replace(".", ",");

/** Resumen en texto del mundo, pensado para que una IA razone sobre el espacio sin ver la geometría. */
export function describeWorld(world: World): string {
  const lines: string[] = [`Mundo "${world.name}": ${world.rooms.length} habitación(es), ${world.items.length} mueble(s). Medidas en mm. Los offsets se miden desde el extremo izquierdo de cada muro mirándolo desde dentro.`];
  for (const room of world.rooms) {
    lines.push(`\n## ${room.name} (id: ${room.id}) · ${room.width} x ${room.depth} x ${room.height} alto · ${m2(room.width, room.depth)} m²`);
    // La forma, solo si no es rectangular: las medidas de arriba son las del rectángulo, por fuera de los recortes.
    const shape = roomShape(room);
    if (shape !== "rectangular") {
      const cuts = (room.blocks ?? []).filter((b) => isCutout(room, b)).map((b) => `${b.name} (id: ${b.id})`);
      const note = roomOutline(room).note;
      lines.push(`Forma: ${SHAPE_WORDS[shape]} por ${cuts.length > 1 ? `${cuts.slice(0, -1).join(", ")} y ${cuts[cuts.length - 1]}` : cuts[0]}; las medidas de arriba son por fuera ${cuts.length > 1 ? "de los recortes" : "del recorte"}.${note ? ` ${note}` : ""}`);
    }
    for (const wall of ["north", "east", "south", "west"] as WallSide[]) {
      const ops = effectiveOpenings(world, room, wall).map((o) => `${o.type === "door" ? "puerta" : o.type === "window" ? "ventana" : "paso"} ${o.width}x${o.height} en ${o.offset}–${o.offset + o.width}${o.sill ? `, antepecho ${o.sill}` : ""}${o.ownerRoomId !== room.id ? ` (id ${o.id}, guardada en ${o.ownerRoomId})` : ""}${doorSideNote(world, room, o)}`);
      const adj = adjacentWall(world, room, wall);
      lines.push(`- ${WALL_NAMES[wall]} (${wall}): largo ${wallLength(room, wall)}, grosor ${room.wallThickness[wall]}${adj ? `, compartido con ${adj.room.name} (su ${WALL_NAMES[adj.wall]})` : ""}${ops.length ? `; ${ops.join("; ")}` : ""}`);
    }
    if (room.blocks?.length) {
      lines.push(`Macizos (columnas, buitrones, esquinas cerradas; x desde el muro oeste, z desde el muro norte). Piso libre: ${m2(roomArea(room), 1)} m².`);
      for (const b of room.blocks) {
        if (b.kind === "wall") { const ns = b.depth > b.width; lines.push(`- ${b.name} (id: ${b.id}): muro interior de ${ns ? b.depth : b.width} de largo y ${ns ? b.width : b.depth} de grosor, de ${ns ? "norte a sur" : "oeste a este"}${b.height ? `, alto ${b.height}` : ", hasta el techo"}, x ${b.x}–${b.x + b.width}, z ${b.z}–${b.z + b.depth}`); continue; }
        lines.push(`- ${b.name} (id: ${b.id}): ${b.width} x ${b.depth}${b.height ? `, alto ${b.height}` : ", hasta el techo"}, x ${b.x}–${b.x + b.width}, z ${b.z}–${b.z + b.depth}`);
      }
    }
    lines.push(...describeElectrical(room));
    const items = world.items.filter((i) => i.roomId === room.id);
    if (items.length) lines.push("Muebles:");
    for (const i of items) {
      const p = i.params;
      if (i.kind === "appliance") {
        lines.push(`- ${i.name} (id: ${i.id}): electrodoméstico (${i.appliance?.type}) ${p.width} x ${p.height} x ${p.depth}, en ${WALL_NAMES[i.wall]} de ${i.offset} a ${i.offset + p.width}${i.gap ? `, separado ${i.gap} del muro` : ""}${i.elevation ? `, a ${i.elevation} del piso` : ""}`);
        continue;
      }
      if (i.kind === "frame") {
        const meta = itemModel(i).meta as { profile: string; steelKg: number; joint: string };
        lines.push(`- ${i.name} (id: ${i.id}): estructura de tubo ${p.width} x ${p.height} x ${p.depth}, en ${WALL_NAMES[i.wall]} de ${i.offset} a ${i.offset + p.width}${i.gap ? `, suelta, separada ${i.gap} del muro, mirando al ${FACING[i.wall]}` : ""}; ${i.frame?.type === "shelving" ? `estantería de ${i.frame.levels ?? 4} niveles` : "mesa"}, perfil ${meta.profile}, ${meta.steelKg} kg de acero, ${meta.joint === "weld" ? "soldada" : "atornillada"}${i.frame?.top === false ? ", sin tablero" : ", con tablero"}`);
        continue;
      }
      if (p.panelOnly) {
        lines.push(`- ${i.name} (id: ${i.id}): ${p.width} x ${p.height} x ${p.depth}, en ${WALL_NAMES[i.wall]} de ${i.offset} a ${i.offset + p.width}${i.gap ? `, separado ${i.gap} del muro` : ""}; costado de remate: un solo tablero de pie, sin caja ni puertas`);
        continue;
      }
      lines.push(`- ${i.name} (id: ${i.id}): ${p.width} x ${p.height} x ${p.depth}, en ${WALL_NAMES[i.wall]} de ${i.offset} a ${i.offset + p.width}${i.gap ? `, suelto, separado ${i.gap} del muro, mirando al ${FACING[i.wall]}` : ""}${i.elevation ? `, colgado a ${i.elevation}` : ""}; ${p.doors ?? 0} puerta(s)${p.blind ? ` (esquinero ciego: ${p.blind.width} mm sin puerta del lado ${p.blind.side === "left" ? "izquierdo" : "derecho"})` : ""}, ${p.shelves ?? 0} repisa(s)${p.dividers ? `, ${p.dividers} división(es)` : ""}${p.drawers ? `, ${p.drawers} cajón(es)` : ""}${p.hangingBar ? ", barra de colgar" : ""}, unión ${p.joinery ?? "confirmat"}`);
    }
    if (room.floor) {
      const f = room.floor, plan = planFloor(room, f);
      lines.push(`Piso: ${f.material === "porcelain" ? "porcelanato" : "cerámica"} ${f.tileWidth} x ${f.tileLength}, junta ${f.joint}, ${f.pattern === "brick" ? "trabado" : "recto"}, arranque ${f.start === "center" ? "centrado" : "desde la esquina"}; ${plan.tilesToBuy} piezas en ${plan.boxes} caja(s), pega ${plan.adhesive.type} ${plan.adhesive.kg} kg, boquilla ${plan.grout.kg} kg`);
    }
    const runs = freeWallRuns(world, room.id, { height: 900, minLength: 300 });
    lines.push(`Tramos libres a nivel de piso (≥ 300): ${runs.map((r) => `${WALL_NAMES[r.wall]} ${r.from}–${r.to} (${r.length})`).join("; ") || "ninguno"}`);
  }
  return lines.join("\n");
}
