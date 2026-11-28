import type { CabinetParams } from "./generators/cabinet.js";
import { APPLIANCES, NEED_NAME, missingConnections } from "./appliances.js";
import { addPoint, POINT_HEIGHT } from "./electrical.js";
import { blockOnWall, checkWorld, distanceToWall, effectiveOpenings, freeWallRuns, getRoom, itemBox, placeCabinet, spanOnWall, wallLength, WALL_NAMES, type ElectricPoint, type PlacedItem, type Room, type WallSide, type World } from "./world.js";

/**
 * Cocina lineal por módulos sobre un muro: bajos con mesón y altos, acomodados a los puntos de agua y gas
 * y a los electrodomésticos que ya estén en ese muro o que se pidan. Es un punto de partida para ajustar, no un diseño cerrado.
 */
export interface KitchenOptions {
  roomId: string;
  wall: WallSide;
  /** Dónde arranca, desde la izquierda del muro. Por defecto, el inicio del tramo libre más largo. */
  from?: number;
  /** Largo de la cocina, aparatos incluidos. Por defecto, todo el tramo libre, hasta 4 m. */
  length?: number;
  /** Con muebles altos. Por defecto sí. */
  uppers?: boolean;
  /** Electrodomésticos a los que la cocina les reserva sitio. De cada tipo se usa el primero de la lista. */
  appliances?: KitchenApplianceOption[];
  /** Con sus tomas: una detrás de cada aparato nuevo que la pide y las del mesón. Por defecto no. */
  outlets?: boolean;
}

/** Lo que la cocina acomoda: nevera, lavavajillas, horno y estufa de piso. */
export type KitchenApplianceType = "fridge" | "dishwasher" | "oven" | "range";
export interface KitchenApplianceOption {
  type: KitchenApplianceType;
  /** Ancho real en mm: nevera 500 a 1000, lavavajillas 450 a 600, estufa de piso 500 a 900. El horno no lo usa. */
  width?: number;
  /** Solo nevera: punta de la cocina. Por defecto la escoge Handy. */
  side?: "left" | "right";
}

export interface KitchenModule { name: string; role: "sink" | "stove" | "oven" | "drawers" | "base" | "upper"; offset: number; elevation: number; params: CabinetParams }
export interface KitchenAppliance { type: string; name: string; offset: number; elevation: number; params: { width: number; height: number; depth: number }; /** Ya estaba en el muro: no se coloca otra vez. */ existingId?: string }
/** Toma nueva de la cocina, con protección GFCI. `for` es el nombre del aparato al que sirve; las del mesón no lo llevan. */
export interface KitchenPoint { name: string; offset: number; height: number; for?: string }
export interface KitchenPlan { wall: WallSide; from: number; length: number; modules: KitchenModule[]; /** Aparatos nuevos y los que ya estaban dentro de la fila, por `offset`. */ appliances: KitchenAppliance[]; skipped: { type: KitchenApplianceType; reason: string }[]; /** Tomas nuevas, de izquierda a derecha: primero las de los aparatos y luego las del mesón. Vacío si no se pidieron. */ points: KitchenPoint[]; notes: string[] }

/**
 * Medidas de costumbre: bajos de 90 cm de alto y 60 de fondo; altos de 70 x 35, a 1,5 m del piso.
 * Con aparatos: 25 mm de aire a cada lado de la nevera, 150 para que abra una puerta junto a lo que sobresale,
 * una sola puerta hasta 600 de ancho, 600 para el mueble del horno y 300 entre la nevera y la estufa.
 */
export const KITCHEN = { baseHeight: 900, baseDepth: 600, upperHeight: 700, upperDepth: 350, upperElevation: 1500, sinkWidth: 800, stoveWidth: 600, maxModule: 800, minModule: 300, fridgeAir: 25, doorClear: 150, oneDoorMax: 600, ovenWidth: 600, heatGap: 300 } as const;

const BOARD = 18, PLINTH = 100;
/** Luz bajo el mesón, plano de las puertas de los bajos y plano de las puertas de los altos. */
const UNDER = KITCHEN.baseHeight - BOARD, FRONT = KITCHEN.baseDepth + BOARD, UPPER_FRONT = KITCHEN.upperDepth + BOARD;
/** Márgenes con los que un mueble cuenta como puesto delante de un punto, a lo largo del muro y en altura: los mismos de los avisos. */
const COVER = 40, COVER_UP = 60;
const TYPES: readonly string[] = ["fridge", "dishwasher", "oven", "range"];
const WIDTHS: Partial<Record<KitchenApplianceType, [number, number]>> = { fridge: [500, 1000], dishwasher: [450, 600], range: [500, 900] };
const SIDE = { left: "izquierda", right: "derecha" } as const;

type Side = "left" | "right";
type Skipped = KitchenPlan["skipped"][number];
type WallPoint = ElectricPoint & { offset: number };
interface Fixed { role: "sink" | "stove" | "oven"; offset: number; width: number }
/** Hueco fijo de la fila: un aparato que ya estaba o uno nuevo. `a`-`b` es lo reservado y `boxA`-`boxB` el volumen. */
interface Slot { kind: "old" | "new"; type: string; name: string; a: number; b: number; boxA: number; boxB: number; top: number; reach: number; item?: PlacedItem }
type Try = { why: string } | { why?: undefined; a: number; l: number; h: number };

const other = (s: Side): Side => (s === "left" ? "right" : "left");
const cross = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;
const gapBetween = (a0: number, a1: number, b0: number, b1: number) => Math.max(b0 - a1, a0 - b1);

/** Parte un tramo en módulos iguales de no más de 80 cm (más ancho, la repisa se pandea); el último se queda con lo que sobre de redondear. */
function split(length: number, max: number = KITCHEN.maxModule): number[] {
  const n = Math.ceil(length / max), w = Math.floor(length / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? length - w * (n - 1) : w));
}

/** Reparto de un tramo que toca un aparato que sobresale: solo el módulo que lo toca baja a 600, para llevar una sola puerta. */
function splitBeside(length: number, touchL: boolean, touchR: boolean): number[] {
  const ws = split(length);
  if (!((touchL && ws[0] > KITCHEN.oneDoorMax) || (touchR && ws[ws.length - 1] > KITCHEN.oneDoorMax))) return ws;
  const rest = length - (touchL ? KITCHEN.oneDoorMax : 0) - (touchR ? KITCHEN.oneDoorMax : 0);
  if (rest >= KITCHEN.minModule) return [...(touchL ? [KITCHEN.oneDoorMax] : []), ...split(rest), ...(touchR ? [KITCHEN.oneDoorMax] : [])];
  return split(length, KITCHEN.oneDoorMax);
}

/**
 * Tomas de la cocina: altura de la de cada aparato; 60 mm de margen a los bordes del aparato; 50 cm de un punto de gas a una altura parecida
 * (la regla del aviso `gas-near-electric`); sobre el mesón, una cada 1,2 m en zonas de 30 cm o más; no repite una toma de mesón que ya esté a menos de 60 cm;
 * y no cae encima de otro punto del muro: a menos de 100 mm a lo largo y en altura se corre 150 mm a un lado.
 */
const OUTLET_HEIGHT: Record<string, number> = { fridge: 1200, dishwasher: 300, oven: 300 };
const OUTLETS = { edge: 60, gasClear: 500, every: 1200, minZone: 300, sameWithin: 600, sameFrom: 950, sameTo: 1450, wallEnd: 50, openingClear: 40, boxClear: 100, boxShift: 150 } as const;
const OUTLET_NOTE = "Al colgar los altos, no perfores en la vertical de las tomas: por ahí sube la tubería.";
/** Cómo pedir las tomas. La cocina ya está armada cuando se lee: primero se deshace. */
export const KITCHEN_OUTLET_HINT = 'Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final.';
const listed = (xs: (string | number)[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}` : `${xs[0] ?? ""}`);

/** Por qué no se pudo poner una toma, dicho corto a partir del rechazo de `addPoint`. */
function outletRefusal(message: string): string {
  const what = message.match(/^Ahí está (la ventana|la puerta|el paso)/);
  if (what) return `Ahí está ${what[1]}.`;
  const block = message.match(/lo tapa (.+)\.$/);
  if (block) return `Ese tramo del muro lo tapa ${block[1]}.`;
  if (/^La altura debe estar/.test(message)) return "El cuarto es muy bajo para esa altura.";
  if (/^No cabe: /.test(message)) return "Queda a menos de 50 mm del extremo del muro.";
  return message;
}

/**
 * Tomas de una cocina ya calculada: una detrás de cada aparato nuevo que la pide y no la tiene, y las del mesón.
 * Cada una se ensaya en una copia de la habitación, que se devuelve con las tomas puestas; la que no se puede poner se omite y se dice.
 */
function planOutlets(world: World, room: Room, wall: WallSide, modules: KitchenModule[], fresh: KitchenAppliance[], ranges: [number, number][]): { points: KitchenPoint[]; said: string[]; room: Room } {
  const copy: Room = { ...room, points: [...(room.points ?? [])] };
  const scratch: World = { ...world, rooms: world.rooms.map((r) => (r === room ? copy : r)) };
  const onWall = (room.points ?? []).filter((p): p is WallPoint & { height: number } => p.wall === wall && p.offset !== undefined && p.height !== undefined);
  /** Puntos de gas del muro que chocan con una toma a esa altura. */
  const gasAt = (height: number) => onWall.filter((p) => p.kind === "gas" && Math.abs(p.height - height) < OUTLETS.gasClear).map((p) => p.offset);
  /** El punto que ya ocupa ese sitio del muro, sea del tipo que sea: dos cajas no caben en el mismo lugar. */
  const taken = (x: number, height: number) => onWall.find((p) => Math.abs(p.offset - x) < OUTLETS.boxClear && Math.abs(p.height - height) < OUTLETS.boxClear);
  /** Sitios a un lado de cada punto que está a esa altura, para correr una toma que caería encima de uno. */
  const beside = (height: number) => onWall.filter((p) => Math.abs(p.height - height) < OUTLETS.boxClear).flatMap((p) => [p.offset - OUTLETS.boxShift, p.offset + OUTLETS.boxShift]);
  /** De los sitios posibles entre `lo` y `hi`, el más cercano al que tocaba. */
  const nearest = (spots: number[], to: number, lo: number, hi: number, ok: (x: number) => boolean) => spots.filter((x) => x >= lo && x <= hi && ok(x)).sort((x, y) => Math.abs(x - to) - Math.abs(y - to))[0] as number | undefined;
  const said: string[] = [];
  /** Ensaya la toma; si no se puede, devuelve el motivo. */
  const put = (p: KitchenPoint): string | undefined => {
    try { addPoint(scratch, room.id, { kind: "outlet", name: p.name, wall, offset: p.offset, height: p.height, gfci: true }); return undefined; } catch (e) { return outletRefusal((e as Error).message); }
  };

  // De los aparatos: detrás de cada uno, en su eje. Junto al gas, o si ahí ya hay otro punto, se corre dentro del ancho del aparato.
  const own: KitchenPoint[] = [];
  let plugged = 0; // aparatos nuevos que ya tienen su toma en el muro
  for (const a of fresh.slice().sort((x, y) => x.offset - y.offset)) {
    const height = OUTLET_HEIGHT[a.type];
    if (height === undefined || !APPLIANCES[a.type]?.needs.includes("outlet")) continue;
    const box = itemBox(room, { id: "", name: "", roomId: room.id, kind: "appliance", wall, offset: a.offset, elevation: a.elevation, params: a.params });
    if (!missingConnections(room, a.type, box).includes("outlet")) { plugged++; continue; }
    const name = `Toma · ${a.name.toLowerCase()}`, axis = Math.round(a.offset + a.params.width / 2);
    const gas = gasAt(height), clear = (x: number) => gas.every((g) => Math.abs(x - g) >= OUTLETS.gasClear), free = (x: number) => clear(x) && !taken(x, height);
    const at = free(axis) ? axis : nearest([...gas.flatMap((g) => [g - OUTLETS.gasClear, g + OUTLETS.gasClear]), ...beside(height)], axis, a.offset + OUTLETS.edge, a.offset + a.params.width - OUTLETS.edge, free);
    // El motivo que se dice es el del eje: el gas, o el punto que ya está ahí.
    const there = clear(axis) ? taken(axis, height) : undefined;
    if (at === undefined) { said.push(`${name}: sin poner. Detrás de ${a.name} ${there ? `ya está ${there.name}` : "quedaría a menos de 50 cm del punto de gas"}.`); continue; }
    const point: KitchenPoint = { name, offset: at, height, for: a.name }, bad = put(point);
    if (bad) { said.push(`${name}: sin poner. ${bad}`); continue; }
    own.push(point);
    if (at !== axis) said.push(`${name}: va ${Math.abs(at - axis)} mm a la ${at > axis ? "derecha" : "izquierda"} del eje de ${a.name}, ${there ? `porque ahí ya está ${there.name}` : "para quedar a 50 cm del punto de gas"}.`);
  }

  // Del mesón: zonas útiles de cada tramo, y en cada una las tomas en los centros de partes iguales.
  const height = POINT_HEIGHT.counter, len = wallLength(room, wall);
  const cuts: [number, number][] = [
    [-Infinity, OUTLETS.wallEnd], [len - OUTLETS.wallEnd, Infinity],
    ...modules.filter((m) => m.role === "sink" || m.role === "stove").map((m): [number, number] => [m.offset, m.offset + m.params.width]),
    ...ranges,
    ...gasAt(height).map((g): [number, number] => [g - OUTLETS.gasClear, g + OUTLETS.gasClear]),
    ...effectiveOpenings(world, room, wall).filter((o) => height > o.sill - OUTLETS.openingClear && height < o.sill + o.height + OUTLETS.openingClear).map((o): [number, number] => [o.offset - OUTLETS.openingClear, o.offset + o.width + OUTLETS.openingClear]),
    ...(room.blocks ?? []).flatMap((b): [number, number][] => { const span = blockOnWall(room, b, wall); return span && height < (b.height ?? room.height) ? [span] : []; }),
    // Un mueble que ya estaba contra este muro a esa altura (una repisa, un alto bajo) taparía la toma: ese tramo se salta, con los márgenes del aviso `point-covered`.
    ...world.items.filter((i) => i.roomId === room.id && i.kind !== "appliance").flatMap((i): [number, number][] => {
      const box = itemBox(room, i);
      if (distanceToWall(room, wall, box) > 50 || height <= box.min[1] - COVER_UP || height >= box.max[1] + COVER_UP) return [];
      const [s0, s1] = spanOnWall(room, wall, box);
      return [[s0 - COVER, s1 + COVER]];
    }),
  ];
  let zones = modules.filter((m) => m.params.countertop?.span).map((m): [number, number] => [m.offset, m.offset + m.params.countertop!.span!]);
  for (const [c0, c1] of cuts) zones = zones.flatMap(([a, b]): [number, number][] => (c1 <= a || c0 >= b ? [[a, b]] : ([[a, c0], [c1, b]] as [number, number][]).filter(([x, y]) => y > x)));
  /** Ya hay una toma de mesón a menos de 60 cm de ese sitio. */
  const repeats = (x: number) => onWall.some((p) => p.kind === "outlet" && p.height >= OUTLETS.sameFrom && p.height <= OUTLETS.sameTo && Math.abs(p.offset - x) < OUTLETS.sameWithin);
  const counter: KitchenPoint[] = [], failed = new Map<string, number>();
  let sites = 0, repeated = 0; // sitios de mesón calculados, y los que sobran porque ya tienen su toma en el muro
  for (const [a, b] of zones.sort((x, y) => x[0] - y[0])) {
    const long = b - a;
    if (long < OUTLETS.minZone) continue;
    const n = Math.ceil(long / OUTLETS.every);
    for (let i = 0; i < n; i++) {
      sites++;
      let offset = Math.round(a + (long * (2 * i + 1)) / (2 * n));
      // Una sola toma en la zona: si ahí cae la toma nueva de un aparato, va en su misma vertical y un solo tubo sirve a las dos.
      const below = n === 1 ? own.filter((p) => p.offset >= a && p.offset <= b).sort((x, y) => Math.abs(x.offset - offset) - Math.abs(y.offset - offset))[0] : undefined;
      if (below) offset = below.offset;
      if (repeats(offset)) { repeated++; continue; }
      // Si en ese sitio ya hay otro punto (un interruptor, un punto de agua), se corre a un lado sin salir de su parte de la zona ni pegarse a otra toma nueva; si no hay lado, no se pone.
      const there = taken(offset, height);
      if (there) {
        const spot = nearest(beside(height), offset, a + (long * i) / n, a + (long * (i + 1)) / n, (x) => !taken(x, height) && !repeats(x) && !counter.some((p) => Math.abs(p.offset - x) < OUTLETS.boxClear));
        if (spot === undefined) { const why = `Ahí ya está ${there.name}.`; failed.set(why, (failed.get(why) ?? 0) + 1); continue; }
        offset = spot;
      }
      const point: KitchenPoint = { name: "Toma · mesón", offset, height }, bad = put(point);
      if (bad) failed.set(bad, (failed.get(bad) ?? 0) + 1);
      else { counter.push(point); if (there) said.push(`Toma · mesón: la de ${offset} mm va corrida a un lado, porque en su sitio ya está ${there.name}.`); }
    }
  }
  for (const [why, n] of failed) said.push(`Toma · mesón: ${n} sin poner. ${why}`);
  // Se pidieron y no salió ninguna: se dice por qué, para que no parezca que la orden no se entendió. "Alcanzan" solo si el mesón tenía sitios y todos tienen ya su toma.
  if (!own.length && !counter.length && !said.length) said.push(sites && repeated === sites ? "No puse tomas nuevas: las que ya están en el muro alcanzan."
    : plugged ? "No puse tomas nuevas: los aparatos ya tienen una a menos de un metro y sobre el mesón no quedó sitio libre."
      : "No puse tomas nuevas: no quedó sitio libre para ellas sobre el mesón.");
  return { points: [...own, ...counter], said, room: copy };
}

/** Calcula la cocina sin tocar el mundo. Lanza un error si el pedido no es válido o si en ese muro no cabe ni un módulo. */
export function planKitchen(world: World, opts: KitchenOptions): KitchenPlan {
  const room = getRoom(world, opts.roomId);
  const head: string[] = [], rest: string[] = [], pre: Skipped[] = [];

  // Pedido: un aparato por tipo, con anchos válidos. Se valida antes de mirar el muro.
  const wanted = new Map<KitchenApplianceType, KitchenApplianceOption>();
  for (const a of opts.appliances ?? []) {
    if (!TYPES.includes(a.type)) throw new Error(`La cocina no acomoda "${a.type}". Acomoda: nevera (fridge), lavavajillas (dishwasher), horno (oven) y estufa de piso (range).`);
    const lim = WIDTHS[a.type];
    if (a.width !== undefined && lim && (a.width < lim[0] || a.width > lim[1])) throw new Error(`${APPLIANCES[a.type].label}: el ancho va de ${lim[0]} a ${lim[1]} mm; pediste ${a.width}.`);
    if (!wanted.has(a.type)) wanted.set(a.type, a);
  }

  // Tramo: se escoge como hoy y luego se extiende a través de los aparatos apoyados en este muro.
  const through = world.items.filter((i) => i.roomId === room.id && i.kind === "appliance" && i.wall === opts.wall && (i.gap ?? 0) <= 50 && i.elevation < KITCHEN.baseHeight);
  const runOpts = { height: KITCHEN.baseHeight, elevation: 0, minLength: KITCHEN.minModule };
  const runs = freeWallRuns(world, room.id, runOpts).filter((r) => r.wall === opts.wall);
  const run = opts.from !== undefined ? runs.find((r) => opts.from! >= r.from && opts.from! < r.to) : runs.slice().sort((a, b) => b.length - a.length)[0];
  if (!run) throw new Error(`En el ${WALL_NAMES[opts.wall]} de ${room.name} no hay un tramo libre de al menos ${KITCHEN.minModule} mm${opts.from !== undefined ? ` a partir de ${opts.from} mm` : ""}. Mueve lo que estorba o escoge otro muro.`);
  const view: World = through.length ? { ...world, items: world.items.filter((i) => !through.includes(i)) } : world;
  const wide = through.length ? freeWallRuns(view, room.id, runOpts).filter((r) => r.wall === opts.wall).find((r) => r.from <= run.from && r.to >= run.to) ?? run : run;
  const old: Slot[] = through.map((i): Slot => ({ kind: "old", type: i.appliance?.type ?? "", name: i.name, a: i.offset, b: i.offset + i.params.width, boxA: i.offset, boxB: i.offset + i.params.width, top: i.elevation + i.params.height, reach: (i.gap ?? 0) + i.params.depth, item: i }))
    .sort((x, y) => x.a - y.a);
  // Arranca en el tramo ancho solo si desde ahí alcanza a cubrir la cocina que hoy saldría; si no, donde hoy.
  const cap = (len: number) => Math.min(opts.length ?? Math.min(len, 4000), len);
  let from = opts.from ?? (wide.from + cap(wide.to - wide.from) >= run.from + cap(run.to - run.from) ? wide.from : run.from);
  // La fila empieza y termina en un mueble: un aparato en la punta queda fuera, como vecino.
  for (let s: Slot | undefined; (s = old.find((o) => o.b > from && o.a - from < KITCHEN.minModule));) from = s.b;
  // Si el arranque pedido cae junto a un aparato y después de él ya no hay tramo, es el error de "no hay tramo", no una cocina de 0 mm.
  if (opts.from !== undefined && from !== opts.from && wide.to - from < KITCHEN.minModule) throw new Error(`En el ${WALL_NAMES[opts.wall]} de ${room.name} no hay un tramo libre de al menos ${KITCHEN.minModule} mm a partir de ${opts.from} mm. Mueve lo que estorba o escoge otro muro.`);
  if (opts.from !== undefined && from !== opts.from) rest.push(`La cocina arranca a ${from} mm de la izquierda, después de un electrodoméstico que ya estaba.`);
  const avail = wide.to - from;
  let length = Math.min(opts.length ?? Math.min(avail, 4000), avail);
  let to = from + length;
  for (let s: Slot | undefined; (s = old.find((o) => o.a < to && o.b > from && (o.b > to || to - o.b < KITCHEN.minModule)));) to = s.a;
  length = to - from;
  // La nota va después del recorte: dice el largo que de verdad quedó, también cuando lo corta un aparato que ya estaba.
  if (opts.length && opts.length > length) head.push(`Pediste ${opts.length} mm y el tramo libre da ${length}: la cocina quedó de ${length} mm.`);
  if (length < KITCHEN.minModule) throw new Error(`Una cocina de ${length} mm no da ni para un módulo de ${KITCHEN.minModule}.`);
  const inRow = old.filter((s) => s.a >= from && s.b <= to);

  // Lo pedido que ya está en el muro no se repite, y la estufa de piso ya trae horno: la pedida, o una que ya estaba dentro de la fila o tocándola.
  for (const type of [...wanted.keys()]) {
    if (!through.some((i) => i.appliance?.type === type)) continue;
    pre.push({ type, reason: `${APPLIANCES[type].label}: ya está en este muro. Queda en su sitio.` });
    wanted.delete(type);
  }
  if (wanted.has("oven") && (wanted.has("range") || old.some((s) => s.type === "range" && s.a <= to && s.b >= from))) { pre.push({ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }); wanted.delete("oven"); }

  // Puntos del muro: los que quedan detrás de un aparato que ya estaba son de ese aparato.
  const behind = (p: WallPoint) => old.some((s) => p.offset >= s.a && p.offset <= s.b);
  const wallPoints = (room.points ?? []).filter((p): p is WallPoint => p.wall === opts.wall && p.offset !== undefined);
  const onWall = wallPoints.filter((p) => p.offset > from && p.offset < to && !behind(p));
  const drain = onWall.find((p) => p.kind === "drain") ?? onWall.find((p) => p.kind === "water");
  const gas = onWall.find((p) => p.kind === "gas");
  const boxAt = (offset: number, elevation: number, params: KitchenAppliance["params"]) => itemBox(room, { id: "", name: "", roomId: room.id, kind: "appliance", wall: opts.wall, offset, elevation, params });

  /** Un intento con los aparatos de `want`. Sin ningún mueble, `null`. */
  const attempt = (want: Map<KitchenApplianceType, KitchenApplianceOption>): Pick<KitchenPlan, "modules" | "appliances" | "points" | "notes" | "skipped"> | null => {
    const notes: string[] = [], appliances: KitchenAppliance[] = [], skipped: Skipped[] = [];
    let ovenNote = false;
    const skip = (type: KitchenApplianceType, reason: string) => skipped.push({ type, reason });
    const stoveW = want.has("range") ? want.get("range")!.width ?? APPLIANCES.range.width : KITCHEN.stoveWidth;

    /** Tramos de [lo, hi] entre los aparatos que ya estaban. */
    const segments = (lo: number, hi: number) => {
      const out: [number, number][] = [];
      let c = lo;
      for (const s of inRow) { if (s.b <= lo || s.a >= hi) continue; if (s.a > c) out.push([c, s.a]); c = Math.max(c, s.b); }
      if (c < hi) out.push([c, hi]);
      return out;
    };
    /** Los módulos que mandan en [lo, hi]: el del lavaplatos sobre su desagüe y el de la estufa sobre su gas, con las reglas de hoy dentro del tramo libre de cada punto. `fridge` dice en qué punta va la nevera nueva. */
    const anchors = (lo: number, hi: number, fridge?: Side): { fixed: Fixed[]; said: string[]; shortGas?: number } => {
      const fixed: Fixed[] = [], said: string[] = [];
      const segs = segments(lo, hi);
      const segOf = (p: WallPoint) => segs.find(([a, b]) => p.offset >= a && p.offset <= b);
      // Cuánto se aleja un módulo de 2 puertas de un aparato que sobresale, visto desde el borde de su tramo.
      const pad = (edge: number, dir: -1 | 1) => {
        if (fridge && ((dir < 0 && fridge === "left" && edge === lo) || (dir > 0 && fridge === "right" && edge === hi))) return KITCHEN.doorClear - KITCHEN.fridgeAir;
        const s = old.find((o) => o.reach > FRONT && (dir < 0 ? o.boxB <= edge && edge - o.boxB < KITCHEN.doorClear : o.boxA >= edge && o.boxA - edge < KITCHEN.doorClear));
        return s ? KITCHEN.doorClear - (dir < 0 ? edge - s.boxB : s.boxA - edge) : 0;
      };
      const ds = drain && segOf(drain), gs = gas && segOf(gas);
      const stoveAt = gas && gs && gs[1] - gs[0] >= stoveW ? Math.round(Math.min(Math.max(gas.offset - stoveW / 2, gs[0]), gs[1] - stoveW)) : undefined;
      let sink: Fixed | undefined;
      if (drain && ds && ds[1] - ds[0] >= KITCHEN.sinkWidth) {
        const padL = pad(ds[0], -1), padR = pad(ds[1], 1);
        // Con holgura, el módulo se aleja del aparato que sobresale, pero el desagüe queda dentro y a 150 mm o más de ese costado.
        const a = Math.max(ds[0] + padL, padR ? drain.offset + KITCHEN.doorClear - KITCHEN.sinkWidth : -Infinity);
        const b = Math.min(ds[1] - padR - KITCHEN.sinkWidth, padL ? drain.offset - KITCHEN.doorClear : Infinity);
        const ok = a <= b;
        const [x0, x1] = ok ? [a, b] : [ds[0], ds[1] - KITCHEN.sinkWidth];
        let offset = Math.round(Math.min(Math.max(drain.offset - KITCHEN.sinkWidth / 2, x0), x1)), tight = !ok;
        // Si la holgura le quita el sitio al módulo de la estufa y la regla de hoy no, manda la de hoy.
        const hoy = Math.round(Math.min(Math.max(drain.offset - KITCHEN.sinkWidth / 2, ds[0]), ds[1] - KITCHEN.sinkWidth));
        if (ok && offset !== hoy && stoveAt !== undefined && cross(stoveAt, stoveAt + stoveW, offset, offset + KITCHEN.sinkWidth) && !cross(stoveAt, stoveAt + stoveW, hoy, hoy + KITCHEN.sinkWidth)) { offset = hoy; tight = true; }
        sink = { role: "sink", offset, width: KITCHEN.sinkWidth };
        fixed.push(sink);
        if (tight) {
          const s = old.find((o) => o.reach > FRONT && gapBetween(o.boxA, o.boxB, offset, offset + KITCHEN.sinkWidth) < KITCHEN.doorClear);
          if (s) said.push(`Bajo lavaplatos: queda junto a ${s.name}. La puerta de ese lado no abre del todo.`);
        }
      } else if (drain) said.push("El tramo es más corto que el módulo del lavaplatos (800 mm): no lo puse.");
      if (gs && stoveAt !== undefined) {
        if (sink && cross(stoveAt, stoveAt + stoveW, sink.offset, sink.offset + sink.width)) said.push("El punto de gas queda encima del módulo del lavaplatos: no puse módulo de estufa. Separa los puntos al menos 70 cm.");
        else if (gs[1] - gs[0] >= (sink && ds === gs ? sink.width : 0) + stoveW) fixed.push({ role: "stove", offset: stoveAt, width: stoveW });
      }
      if (!drain) said.push('No hay punto de lavaplatos en este tramo: todos los bajos salieron de puertas. Ponlo con "punto de lavaplatos a 1,5 m de la izquierda" y vuelve a pedir la cocina.');
      return { fixed, said, shortGas: gs && stoveAt === undefined ? gs[1] - gs[0] : undefined };
    };

    // Nevera: en una punta.
    let lo = from, hi = to, fridgeSide: Side | undefined;
    const slots: Slot[] = inRow.map((s) => ({ ...s })); // huecos de la fila: los que estaban y los nuevos
    if (want.has("fridge")) {
      const spec = APPLIANCES.fridge, ask = want.get("fridge")!;
      const w = ask.width ?? spec.width, slotW = w + 2 * KITCHEN.fridgeAir;
      const params = { width: w, height: spec.height, depth: spec.depth };
      if (room.height < spec.height) skip("fridge", `Nevera: sin colocar. Mide ${spec.height} mm de alto y el cuarto ${room.height}.`);
      else if (length - slotW < KITCHEN.minModule) skip("fridge", `Nevera: sin colocar. Pide ${slotW} mm y la cocina mide ${length}: no quedaría ni un mueble de ${KITCHEN.minModule}.`);
      else {
        const base = anchors(from, to).fixed;
        const plugged = (side: Side) => !missingConnections(room, "fridge", boxAt((side === "left" ? from : to - slotW) + KITCHEN.fridgeAir, 0, params)).length;
        const sink0 = base.find((f) => f.role === "sink"), stove0 = base.find((f) => f.role === "stove");
        const cook = stove0 ? stove0.offset + stove0.width / 2 : inRow.filter((s) => s.type === "range").map((s) => (s.a + s.b) / 2)[0];
        // Punta natural: nevera, lavaplatos, estufa. Sin puntos, la derecha solo si es la única con toma cerca.
        const natural: Side = sink0 && cook !== undefined ? (cook > sink0.offset ? "left" : "right")
          : cook !== undefined ? (cook - from < to - cook ? "right" : "left")
            : sink0 ? (drain!.offset - from <= to - drain!.offset ? "left" : "right")
              : plugged("right") && !plugged("left") ? "right" : "left";
        const tall = freeWallRuns(view, room.id, { height: spec.height, elevation: 0 }).filter((r) => r.wall === opts.wall);
        const known = new Set(checkWorld(world).map((i) => i.message));
        const WHY: Record<string, string> = { "blocks-door": "taparía una puerta", "blocks-window": "taparía una ventana", "hits-block": "hay una columna", "items-overlap": "ya hay otro mueble", "door-clearance": "quedaría frente a una puerta" };
        /** Una punta no sirve por la primera razón que falle. */
        const probe = (side: Side): Try => {
          const a = side === "left" ? from : to - slotW, b = a + slotW;
          if (inRow.some((s) => cross(a, b, s.a, s.b))) return { why: "ya hay otro aparato" };
          if (!tall.some((r) => r.from <= a && r.to >= b)) return { why: "estorba una ventana, una puerta u otro mueble" };
          if (wallPoints.some((p) => (p.kind === "water" || p.kind === "drain" || p.kind === "gas") && p.offset >= a && p.offset <= b)) return { why: "quedaría encima de un punto de agua o de gas" };
          if (wallPoints.some((p) => p.kind === "switch" && p.offset > a + KITCHEN.fridgeAir - COVER && p.offset < b - KITCHEN.fridgeAir + COVER && (p.height ?? 0) < spec.height + COVER_UP)) return { why: "taparía un interruptor" };
          const [l, h] = side === "left" ? [b, to] : [from, a];
          const fx = anchors(l, h, side).fixed;
          const sink = fx.find((f) => f.role === "sink"), stove = fx.find((f) => f.role === "stove");
          if (sink0 && !sink) return { why: "deja sin sitio el módulo del lavaplatos" };
          if (stove0 && !stove) return { why: "deja sin sitio el módulo de la estufa" };
          if (sink && gapBetween(a + KITCHEN.fridgeAir, b - KITCHEN.fridgeAir, sink.offset, sink.offset + sink.width) < KITCHEN.doorClear) return { why: "queda muy cerca del lavaplatos" };
          // Cuenta toda estufa de piso que ya estaba en el muro: la de la punta queda fuera de la fila, pero pegada a ella.
          const hot = [...(stove ? [[stove.offset, stove.offset + stove.width]] : []), ...old.filter((s) => s.type === "range").map((s) => [s.a, s.b])];
          if (hot.some(([h0, h1]) => gapBetween(a, b, h0, h1) < KITCHEN.heatGap)) return { why: "queda a menos de 30 cm de la estufa" };
          // Ensayo en una copia: la nevera sola, para ver si tapa una puerta, una ventana, una columna u otro mueble.
          const scratch: World = { ...world, items: [...world.items] };
          try {
            placeCabinet(scratch, { roomId: room.id, wall: opts.wall, offset: a + KITCHEN.fridgeAir, params, appliance: { type: "fridge" } });
            const bad = checkWorld(scratch).find((i) => WHY[i.code] && !known.has(i.message));
            if (bad) return { why: WHY[bad.code] };
          } catch { return { why: "no cabe en el cuarto" }; }
          return { a, l, h };
        };
        const first = ask.side ?? natural, order = [first, other(first)];
        const tries = order.map(probe), k = tries.findIndex((t) => t.why === undefined), pick = tries[k];
        if (!pick || pick.why !== undefined) skip("fridge", `Nevera: sin colocar. ${tries[0].why === tries[1].why ? `En las dos puntas, ${tries[0].why}` : `A la ${SIDE[order[0]]}, ${tries[0].why}. A la ${SIDE[order[1]]}, ${tries[1].why}`}. Ponla en otro muro: clic en el muro y escribe "nevera". O deshaz, ponla primero en este muro y pide la cocina otra vez.`);
        else {
          fridgeSide = order[k];
          if (k > 0) notes.push(`Nevera: a la ${SIDE[order[0]]}, ${tries[0].why}. Va a la ${SIDE[order[1]]}.`);
          appliances.push({ type: "fridge", name: spec.label, offset: pick.a + KITCHEN.fridgeAir, elevation: 0, params });
          slots.push({ kind: "new", type: "fridge", name: spec.label, a: pick.a, b: pick.a + slotW, boxA: pick.a + KITCHEN.fridgeAir, boxB: pick.a + slotW - KITCHEN.fridgeAir, top: spec.height, reach: spec.depth });
          [lo, hi] = [pick.l, pick.h];
        }
      }
    }

    // Módulos que mandan.
    const { fixed, said, shortGas } = anchors(lo, hi, fridgeSide);
    notes.push(...said);
    const sink = fixed.find((f) => f.role === "sink");
    let stove = fixed.find((f) => f.role === "stove");
    const stops = () => [...slots.map((s) => ({ a: s.a, b: s.b, cab: false })), ...fixed.map((f) => ({ a: f.offset, b: f.offset + f.width, cab: true }))];
    /** Espacio libre a cada lado de un módulo, hasta lo primero que haya. */
    const freeBeside = (f: Fixed): [number, number] => { const st = stops(); return [f.offset - Math.max(lo, ...st.filter((s) => s.b <= f.offset).map((s) => s.b)), Math.min(hi, ...st.filter((s) => s.a >= f.offset + f.width).map((s) => s.a)) - f.offset - f.width]; };

    // Estufa de piso: toma el sitio del módulo de la estufa.
    if (want.has("range")) {
      if (!stove) skip("range", gas ? "Estufa de piso: sin colocar. En este tramo no salió sitio para la estufa." : 'Estufa de piso: sin colocar. Va sobre el punto de gas y en este tramo no hay. Deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez.');
      else {
        const spec = APPLIANCES.range;
        fixed.splice(fixed.indexOf(stove), 1);
        appliances.push({ type: "range", name: spec.label, offset: stove.offset, elevation: 0, params: { width: stoveW, height: spec.height, depth: spec.depth } });
        slots.push({ kind: "new", type: "range", name: spec.label, a: stove.offset, b: stove.offset + stoveW, boxA: stove.offset, boxB: stove.offset + stoveW, top: spec.height, reach: spec.depth });
        stove = undefined;
      }
    }

    // Lavavajillas: pegado al módulo del lavaplatos, con un mueble al otro lado que apoye el mesón.
    if (want.has("dishwasher")) {
      const spec = APPLIANCES.dishwasher, w = want.get("dishwasher")!.width ?? spec.width;
      if (!sink) skip("dishwasher", drain ? "Lavavajillas: sin colocar. Va junto al lavaplatos y aquí no salió módulo de lavaplatos." : "Lavavajillas: sin colocar. Va junto al lavaplatos y aquí no hay punto de lavaplatos. Deshaz, ponlo y pide la cocina otra vez.");
      else {
        const st = stops();
        const probe = (side: Side) => {
          const a = side === "left" ? sink.offset - w : sink.offset + sink.width, b = a + w;
          if (a < lo || b > hi || st.some((s) => cross(a, b, s.a, s.b))) return undefined;
          const next = side === "left" ? st.filter((s) => s.b <= a).sort((x, y) => y.b - x.b)[0] : st.filter((s) => s.a >= b).sort((x, y) => x.a - y.a)[0];
          const free = side === "left" ? a - (next ? next.b : lo) : (next ? next.a : hi) - b;
          return next?.cab || free >= KITCHEN.minModule ? a : undefined;
        };
        const [L, R] = freeBeside(sink);
        // Lado preferido: el contrario a la estufa; sin estufa, el de menos espacio libre.
        const cook = [...slots.filter((s) => s.type === "range").map((s) => s.a), ...(stove ? [stove.offset] : [])][0];
        const first: Side = cook !== undefined ? (cook > sink.offset ? "left" : "right") : L <= R ? "left" : "right";
        const a = probe(first) ?? probe(other(first));
        if (a === undefined) skip("dishwasher", `Lavavajillas: sin colocar. Pide ${w} mm junto al lavaplatos y un mueble de ${KITCHEN.minModule} al otro lado, para apoyar el mesón. Hay ${L} mm a la izquierda del lavaplatos y ${R} a la derecha.`);
        else {
          appliances.push({ type: "dishwasher", name: spec.label, offset: a, elevation: 0, params: { width: w, height: spec.height, depth: spec.depth } });
          slots.push({ kind: "new", type: "dishwasher", name: spec.label, a, b: a + w, boxA: a, boxB: a + w, top: spec.height, reach: spec.depth });
        }
      }
    }

    // Horno: en su propio módulo, pegado al de la estufa, que sigue abierto y con la válvula a la mano.
    if (want.has("oven")) {
      const spec = APPLIANCES.oven, w = KITCHEN.ovenWidth;
      if (!stove) skip("oven", gas ? "Horno: sin colocar. Va junto al módulo de la estufa y aquí no salió." : 'Horno: sin colocar. Va junto al módulo de la estufa y aquí no hay. Si la estufa es de gas, deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez. Si es eléctrica, pon el horno aparte: clic en el muro y escribe "horno".');
      else {
        const st = stops(), at = stove;
        const probe = (side: Side) => { const a = side === "left" ? at.offset - w : at.offset + at.width; return a >= lo && a + w <= hi && !st.some((s) => cross(a, a + w, s.a, s.b)) && segments(lo, hi).some(([x, y]) => a >= x && a + w <= y) ? a : undefined; };
        const [L, R] = freeBeside(at);
        // Lado preferido: el contrario al lavaplatos; sin lavaplatos, el de más espacio.
        const first: Side = sink ? (sink.offset < at.offset ? "right" : "left") : R >= L ? "right" : "left";
        const a = probe(first) ?? probe(other(first));
        if (a === undefined) skip("oven", `Horno: sin colocar. Pide ${w} mm junto al módulo de la estufa. Hay ${L} mm a la izquierda y ${R} a la derecha.`);
        else {
          fixed.push({ role: "oven", offset: a, width: w });
          appliances.push({ type: "oven", name: spec.label, offset: a + BOARD, elevation: PLINTH + BOARD, params: { width: w - 2 * BOARD, height: spec.height, depth: spec.depth } });
          ovenNote = true;
        }
      }
    }

    // Fila de bajos: fijos y huecos en orden, y relleno entre ellos.
    const rowEls = [...fixed.map((f) => ({ a: f.offset, b: f.offset + f.width, fixed: f, slot: undefined })), ...slots.map((s) => ({ a: s.a, b: s.b, fixed: undefined, slot: s }))].sort((x, y) => x.a - y.a);
    const proud = [...old, ...slots.filter((s) => s.kind === "new")];
    const near = (s: Slot, x: number, dir: -1 | 1) => (dir < 0 ? s.boxB <= x && x - s.boxB < KITCHEN.doorClear : s.boxA >= x && s.boxA - x < KITCHEN.doorClear);
    const proudNear = (x: number, dir: -1 | 1) => proud.some((s) => s.reach > FRONT && near(s, x, dir));
    const base = { height: KITCHEN.baseHeight, depth: KITCHEN.baseDepth, joinery: "minifix" as const, plinthHeight: PLINTH };
    const modules: KitchenModule[] = [];
    let plain = 0, turned = false, bare = false, gasOpen = false;
    const isCook = (e?: typeof rowEls[number]) => !!e && (e.fixed ? e.fixed.role !== "sink" : e.slot.type === "range");
    /** Puertas del módulo que toca un aparato que sobresale: una sola, con la bisagra al otro lado; entre dos, ninguna. */
    const doorsFor = (w: number, touchL: boolean, touchR: boolean): Pick<CabinetParams, "doors" | "hingeSide"> => {
      if (touchL && touchR) { bare = true; return { doors: 0 }; }
      if (touchL || touchR) turned = true;
      return touchL ? { doors: 1, hingeSide: "right" } : touchR ? { doors: 1 } : { doors: w <= 500 ? 1 : 2 };
    };
    // En una fila con aparatos, un punto de gas o de agua puede quedar donde no cabe su módulo, o al borde del relleno vecino: ese módulo se acomoda a él.
    const service = slots.length || fixed.some((f) => f.role === "oven") ? wallPoints.filter((p) => (p.kind === "gas" || p.kind === "drain" || p.kind === "water") && (p.height ?? 0) < KITCHEN.baseHeight + COVER_UP) : [];
    const over = (x: number, w: number, kinds: string[]) => service.filter((p) => kinds.includes(p.kind) && p.offset > x - COVER && p.offset < x + w + COVER);
    /** `stoveSide` dice de qué lado del tramo queda la estufa, para poner ahí la cajonera. */
    const fill = (start: number, end: number, stoveSide: "before" | "after" | null) => {
      const gap = end - start;
      if (gap <= 0) return;
      if (gap < KITCHEN.minModule) { notes.push(`Queda un remate de ${gap} mm a ${start} mm de la izquierda: se tapa con una regleta del mismo tablero.`); return; }
      const proudL = proudNear(start, -1), proudR = proudNear(end, 1);
      let x = start;
      splitBeside(gap, proudL, proudR).forEach((w, i, all) => {
        // Sobre el gas, abierto, con la válvula a la mano; sobre el agua o el desagüe, sin cajones, y sobre el desagüe, sin repisa.
        const onGas = over(x, w, ["gas"]), wet = over(x, w, ["drain", "water"]);
        const open = onGas.length > 0, noShelf = wet.some((p) => p.kind === "drain" || p === drain);
        if (gas && onGas.includes(gas)) gasOpen = true;
        // Junto a la estufa, cajones para ollas y cubiertos; el resto, puertas.
        const drawers = stoveSide !== null && w >= 400 && i === (stoveSide === "after" ? all.length - 1 : 0) && !modules.some((m) => m.role === "drawers") && !open && !wet.length;
        modules.push(drawers
          ? { name: "Cajonera de cocina", role: "drawers", offset: x, elevation: 0, params: { ...base, width: w, drawers: 3, drawerHeight: 240 } }
          : { name: `Bajo ${++plain}`, role: "base", offset: x, elevation: 0, params: { ...base, width: w, ...(open ? { doors: 0 } : doorsFor(w, proudL && i === 0, proudR && i === all.length - 1)), shelves: noShelf ? 0 : 1 } });
        x += w;
      });
    };
    let cursor = from, prev: typeof rowEls[number] | undefined;
    for (const e of rowEls) {
      fill(cursor, e.a, isCook(e) ? "after" : isCook(prev) ? "before" : null);
      const f = e.fixed;
      if (f) modules.push(f.role === "sink"
        ? { name: "Bajo lavaplatos", role: "sink", offset: f.offset, elevation: 0, params: { ...base, width: f.width, doors: 2, shelves: 0 } }
        // Abiertos: el del horno lleva el aparato dentro y el de la estufa deja la válvula de gas a la mano y ventilada.
        : f.role === "oven" ? { name: "Bajo horno", role: "oven", offset: f.offset, elevation: 0, params: { ...base, width: f.width, doors: 0, shelves: 0 } }
          : { name: "Bajo estufa", role: "stove", offset: f.offset, elevation: 0, params: { ...base, width: f.width, doors: 0, shelves: 1 } });
      cursor = Math.max(cursor, e.b); prev = e;
    }
    fill(cursor, to, isCook(prev) ? "before" : null);
    modules.sort((a, b) => a.offset - b.offset);
    if (!modules.length) return null;
    if (gasOpen && shortGas !== undefined) notes.push(`El punto de gas quedó en un tramo de ${shortGas} mm, más corto que el módulo de la estufa: ese mueble va abierto.`);

    // Mesón por tramos: lo corta lo que no cabe debajo o no tiene mueble a los dos lados. En cada tramo lo lleva el primer módulo y los demás van debajo.
    const under = (s: Slot) => s.top <= UNDER && s.reach <= FRONT;
    const line = [...modules.map((m) => ({ a: m.offset, m, s: undefined })), ...slots.map((s) => ({ a: s.a, m: undefined, s }))].sort((x, y) => x.a - y.a);
    const tramos: KitchenModule[][] = [[]];
    line.forEach((e, i) => {
      if (e.m) { tramos[tramos.length - 1].push(e.m); return; }
      if (under(e.s) && !!line[i - 1]?.m && !!line[i + 1]?.m) return;
      tramos.push([]);
      if (under(e.s) && e.s.kind === "old") notes.push(`${e.s.name}: queda sin mesón encima, porque no tiene mueble a los dos lados.`);
    });
    const spans = tramos.filter((t) => t.length).map((t) => {
      const span = t[t.length - 1].offset + t[t.length - 1].params.width - t[0].offset;
      t.forEach((m, i) => { m.params = i === 0 ? { ...m.params, countertop: { span } } : { ...m.params, underCountertop: true }; });
      return span;
    });
    if (spans.length > 1) notes.push(`El mesón va en ${spans.length} tramos: ${spans.length > 2 ? `${spans.slice(0, -1).join(", ")} y ${spans[spans.length - 1]}` : spans.join(" y ")} mm.`);
    for (const span of spans) if (span > 2440) notes.push(spans.length > 1 ? `El tramo de ${span} mm no sale de un tablero de 2,44 m: se hace con unión, o se compra postformado o en piedra por metro.` : `El mesón mide ${span} mm y no sale de un tablero de 2,44 m: se hace en dos tramos con unión, o se compra postformado o en piedra por metro.`);
    if (modules.some((m) => m.role === "sink")) notes.push("El mesón lleva el calado del lavaplatos: se marca con la plantilla del fabricante y se corta con caladora.");
    if (modules.some((m) => m.role === "stove")) notes.push("El mesón lleva el calado de la estufa si es de empotrar; si es de piso, quita ese módulo y deja el espacio.");

    if (opts.uppers !== false) {
      const high = freeWallRuns(world, room.id, { height: KITCHEN.upperHeight, elevation: KITCHEN.upperElevation, minLength: KITCHEN.minModule }).filter((r) => r.wall === opts.wall);
      if (KITCHEN.upperElevation + KITCHEN.upperHeight > room.height) notes.push(`El cuarto mide ${room.height} mm de alto: no caben muebles altos a ${KITCHEN.upperElevation} mm.`);
      else {
        let n = 0;
        const stoveM = modules.find((m) => m.role === "stove");
        // Sin mueble: sobre la estufa va la campana, y los aparatos que llegan a menos de 30 cm de esa altura ocupan su hueco entero.
        const holes = [...(stoveM ? [[stoveM.offset, stoveM.offset + stoveM.params.width]] : []), ...slots.filter((s) => s.type === "range" || s.top > KITCHEN.upperElevation - 300).map((s) => [s.a, s.b])].sort((x, y) => x[0] - y[0]);
        const pieces: [number, number][] = [];
        for (const r of high) {
          let a = Math.max(r.from, from);
          const b = Math.min(r.to, to);
          for (const [h0, h1] of holes) { if (!(a < h1 && h0 < b)) continue; pieces.push([a, h0]); a = h1; }
          pieces.push([a, b]);
        }
        const tallNear = (x: number, dir: -1 | 1) => proud.some((s) => s.top > KITCHEN.upperElevation && s.reach > UPPER_FRONT && near(s, x, dir));
        for (const [a, b] of pieces) {
          if (b - a < KITCHEN.minModule) continue;
          const tl = tallNear(a, -1), tr = tallNear(b, 1);
          let x = a;
          splitBeside(b - a, tl, tr).forEach((w, i, all) => { modules.push({ name: `Alto ${++n}`, role: "upper", offset: x, elevation: KITCHEN.upperElevation, params: { width: w, height: KITCHEN.upperHeight, depth: KITCHEN.upperDepth, ...doorsFor(w, tl && i === 0, tr && i === all.length - 1), shelves: 1, joinery: "minifix" } }); x += w; });
        }
        if (stoveM || slots.some((s) => s.type === "range")) notes.push("Sobre la estufa dejé libre para la campana.");
        if (!n) notes.push("No quedó tramo libre para muebles altos: una ventana u otro mueble ocupa esa altura.");
      }
    }
    if (turned) notes.push("Junto a un aparato que sobresale, el mueble lleva una sola puerta que abre hacia el otro lado.");
    if (bare) notes.push("Entre dos aparatos que sobresalen, el mueble va abierto, sin puertas.");
    if (ovenNote) notes.push("Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.");

    // Tomas, solo si se piden: las de los aparatos nuevos y las del mesón. No mueven ningún mueble.
    const wired = opts.outlets ? planOutlets(world, room, opts.wall, modules, appliances, [...old, ...slots.filter((s) => s.kind === "new")].filter((s) => s.type === "range").map((s): [number, number] => [s.boxA, s.boxB])) : undefined;
    // La nota de no perforar solo va si la cocina trae altos que colgar.
    if (wired) notes.push(...(wired.points.length && modules.some((m) => m.role === "upper") ? [OUTLET_NOTE] : []), ...wired.said);

    // Conexiones que faltan, en una sola frase, contando las tomas del plan. La cocina no crea puntos de agua ni de gas.
    const wiredRoom = wired?.room ?? room;
    const lacking = appliances.map((a) => ({ name: a.name, needs: missingConnections(wiredRoom, a.type, boxAt(a.offset, a.elevation, a.params)) })).filter((l) => l.needs.length);
    if (lacking.length) notes.push(`Falta por conectar: ${lacking.map((l) => `${l.name} (${l.needs.map((k) => NEED_NAME[k]).join(", ")})`).join("; ")}.`);
    if (!wired && lacking.some((l) => l.needs.includes("outlet"))) notes.push(KITCHEN_OUTLET_HINT);
    const reused = slots.filter((s) => s.kind === "old").map((s): KitchenAppliance => ({ type: s.type, name: s.name, offset: s.item!.offset, elevation: s.item!.elevation, params: { width: s.item!.params.width, height: s.item!.params.height, depth: s.item!.params.depth }, existingId: s.item!.id }));
    return { modules, appliances: [...appliances, ...reused].sort((x, y) => x.offset - y.offset), points: wired?.points ?? [], notes, skipped };
  };

  // Un aparato que no cabe no detiene la orden: la cocina sale sin él y lo dice.
  let out = attempt(wanted);
  const wideRange = wanted.get("range")?.width ?? 0;
  if (out && wideRange > KITCHEN.stoveWidth && out.skipped.some((s) => s.type === "range")) {
    // Una estufa de piso ancha que no cabe no deja el gas sin su módulo: se repite sin ella.
    const less = new Map(wanted);
    less.delete("range");
    const alt = attempt(less);
    if (alt && alt.modules.some((m) => m.role === "stove")) { pre.push({ type: "range", reason: `Estufa de piso: sin colocar. Pide ${wideRange} mm sobre el punto de gas y no caben. Queda el módulo de la estufa.` }); wanted.delete("range"); out = alt; }
  }
  if (!out && wanted.has("range")) { wanted.delete("range"); pre.push({ type: "range", reason: "Estufa de piso: sin colocar. No quedaría ni un mueble en la cocina." }); out = attempt(wanted); }
  if (!out && wanted.size) { for (const t of wanted.keys()) pre.push({ type: t, reason: `${APPLIANCES[t].label}: sin colocar. No quedaría ni un mueble en la cocina.` }); wanted.clear(); out = attempt(wanted); }
  if (!out) throw new Error(`En ese tramo no queda sitio ni para un módulo de ${KITCHEN.minModule} mm.`);
  const skipped = [...pre, ...out.skipped];
  return { wall: opts.wall, from, length, modules: out.modules, appliances: out.appliances, skipped, points: out.points, notes: [...head, ...skipped.map((s) => s.reason), ...rest, ...out.notes] };
}

/** Coloca la cocina en el mundo: primero los muebles, luego los aparatos nuevos y al final las tomas del plan. Si algo no se puede colocar, no queda nada. */
export function buildKitchen(world: World, opts: KitchenOptions): { plan: KitchenPlan; items: PlacedItem[]; points: ElectricPoint[] } {
  const plan = planKitchen(world, opts);
  const room = getRoom(world, opts.roomId);
  const before = world.items.length, pointsBefore = room.points;
  try {
    const items = [
      ...plan.modules.map((m) => placeCabinet(world, { roomId: opts.roomId, wall: opts.wall, offset: m.offset, elevation: m.elevation, name: m.name, params: m.params })),
      ...plan.appliances.filter((a) => !a.existingId).map((a) => placeCabinet(world, { roomId: opts.roomId, wall: opts.wall, offset: a.offset, elevation: a.elevation, name: a.name, params: a.params, appliance: { type: a.type } })),
    ];
    const points = plan.points.map((p) => addPoint(world, opts.roomId, { kind: "outlet", name: p.name, wall: opts.wall, offset: p.offset, height: p.height, gfci: true }));
    return { plan, items, points };
  } catch (e) {
    world.items.length = before;
    // `addPoint` cambia la lista por una nueva: devolver la de antes deja los puntos como estaban, también si no había lista.
    if (pointsBefore) room.points = pointsBefore; else delete room.points;
    throw e;
  }
}

/** La cocina dicha en una frase por módulo. Con aparatos, la fila se dice de izquierda a derecha. */
export function describeKitchen(plan: KitchenPlan): string[] {
  const bases = plan.modules.filter((m) => m.role !== "upper"), uppers = plan.modules.filter((m) => m.role === "upper");
  const tramos = bases.filter((m) => m.params.countertop).length;
  const parts = [`${bases.length} bajo(s) con mesón ${tramos > 1 ? `en ${tramos} tramos` : "corrido"}`, ...(plan.appliances.length ? [`${plan.appliances.length} electrodoméstico(s)`] : []), ...(uppers.length ? [`${uppers.length} alto(s)`] : [])];
  // El horno no sale aparte: va en el paréntesis de su mueble.
  const housed = (m: KitchenModule) => plan.appliances.find((a) => a.elevation > 0 && a.offset >= m.offset && a.offset + a.params.width <= m.offset + m.params.width);
  const row = [
    ...bases.map((m) => ({ at: m.offset, text: `${m.name} ${m.params.width}${housed(m) ? ` (con ${housed(m)!.name})` : ""}` })),
    ...plan.appliances.filter((a) => !bases.some((m) => housed(m) === a)).map((a) => ({ at: a.offset, text: `${a.name} ${a.params.width}${a.existingId ? " (ya estaba)" : ""}` })),
  ].sort((x, y) => x.at - y.at);
  // Tomas nuevas: la de cada aparato con su sitio y su altura, y las del mesón juntas.
  const own = plan.points.filter((p) => p.for), counter = plan.points.filter((p) => !p.for);
  const outlets = [
    ...own.map((p, i) => `${p.for!.toLowerCase()} a ${p.offset}${i ? "" : " mm de la izquierda"} y ${p.height}${i ? "" : " del piso"}`),
    ...(counter.length ? [`${counter.length} sobre el mesón a ${counter[0].height} del piso, a ${listed(counter.map((p) => p.offset))} mm${own.length ? "" : " de la izquierda"}`] : []),
  ];
  return [
    `Cocina de ${plan.length} mm en el ${WALL_NAMES[plan.wall]}, desde ${plan.from} mm de la izquierda: ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : parts[0]}.`,
    plan.appliances.length ? `De izquierda a derecha: ${row.map((r) => r.text).join(" · ")}.` : `Bajos: ${bases.map((m) => `${m.name} ${m.params.width}`).join(" · ")}.`,
    ...(uppers.length ? [`Altos: ${uppers.map((m) => `${m.name} ${m.params.width}`).join(" · ")}.`] : []),
    ...(outlets.length ? [`Tomas nuevas, con protección GFCI: ${outlets.join("; ")}.`] : []),
    ...plan.notes,
  ];
}
