import { COUNTERTOPS, CUTOUT, CUTOUT_NAME, countertopMaterial, countertopWords, defaultCutout, pickJoints, type CabinetParams, type CountertopMaterial, type CountertopOptions } from "./generators/cabinet.js";
import type { Cutout } from "./model/index.js";
import { APPLIANCES, NEED_NAME, missingConnections } from "./appliances.js";
import { addPoint, POINT_HEIGHT } from "./electrical.js";
import type { AABB } from "./collision.js";
import { blockBox, blockOnWall, checkWorld, distanceToWall, doorSweeps, effectiveOpenings, freeWallRuns, frontDepth, getRoom, itemBox, itemTransform, localToWorld, OPPOSITE, placeCabinet, roomSpan, spanOnWall, sweepOnWall, wallLength, WALL_NAMES, type ElectricPoint, type PlacedItem, type Room, type WallSide, type World, type WorldIssue } from "./world.js";

/**
 * Cocina lineal por módulos sobre un muro: bajos con mesón y altos, acomodados a los puntos de agua y gas
 * y a los electrodomésticos que ya estén en ese muro o que se pidan. Es un punto de partida para ajustar, no un diseño cerrado.
 */
export interface KitchenOptions {
  roomId: string;
  wall: WallSide;
  /** Dónde arranca, desde la izquierda del muro. Por defecto, el inicio del tramo libre más largo. */
  from?: number;
  /** Largo de la cocina, aparatos incluidos. Por defecto, todo el tramo libre, hasta 4 m. En la L, el del brazo de este muro, contando la esquina. */
  length?: number;
  /** Con muebles altos. Por defecto sí. */
  uppers?: boolean;
  /** Electrodomésticos a los que la cocina les reserva sitio. De cada tipo se usa el primero de la lista. */
  appliances?: KitchenApplianceOption[];
  /** Con sus tomas: una detrás de cada aparato nuevo que la pide y las del mesón. Por defecto no. */
  outlets?: boolean;
  /** Con mueble puente sobre cada nevera de la fila. Por defecto sí. Solo cuenta si la cocina lleva altos y caben en el cuarto. */
  bridge?: boolean;
  /**
   * Cocina en L: sigue por el muro vecino de una de las dos esquinas de este muro. Sin esto, la cocina va en línea.
   * `side` es la esquina, mirando el muro desde dentro; por defecto, la del muro vecino con más tramo libre desde ella, y en empate la derecha.
   * `length` es el largo del brazo de ese muro, contando la esquina; por defecto, su tramo libre desde ella, hasta 4 m.
   * `from`, si se da, es la punta libre del brazo de este muro, y solo con la esquina a la derecha.
   */
  corner?: KitchenCornerOption;
  /**
   * Isla de guardado frente a la fila del muro (en la L, frente al brazo de este muro), paralela a ella y mirando hacia ella. Sin esto, la cocina va sin isla.
   * `width` es su ancho, de 900 a 3000; por defecto, el de la fila de bajos sin nevera ni torre, hasta 2400. `aisle` es el pasillo entre los dos mesones, de 900 a 1500; por defecto 1000.
   * Si no cabe, la cocina se arma igual sin ella y `skipped` dice por qué.
   */
  island?: boolean | KitchenIslandOption;
  /** De qué es el mesón: del mismo tablero (`melamine`, por defecto) o uno por metro. La isla y la L llevan el mismo. */
  countertop?: { material: CountertopMaterial };
  /** Medidas de los calados, si no son las de costumbre (lavaplatos 760 x 440, estufa de empotrar 560 x 490). Ver `CUTOUT_LIMITS`. */
  cutouts?: { sink?: KitchenCutoutSize; cooktop?: KitchenCutoutSize };
}

export interface KitchenCutoutSize { width: number; depth: number }
/** Medidas que se pueden pedir para cada calado: ancho y fondo, en mm. */
export const CUTOUT_LIMITS: Record<Cutout["kind"], { width: [number, number]; depth: [number, number] }> = { sink: { width: [300, 1000], depth: [300, 550] }, cooktop: { width: [400, 900], depth: [400, 550] } };

export interface KitchenCornerOption { side?: "left" | "right"; length?: number }
export interface KitchenIslandOption { width?: number; aisle?: number }

/** Lo que la cocina acomoda: nevera, lavavajillas, horno y estufa de piso. */
export type KitchenApplianceType = "fridge" | "dishwasher" | "oven" | "range";
export interface KitchenApplianceOption {
  type: KitchenApplianceType;
  /** Ancho real en mm: nevera 500 a 1000, lavavajillas 450 a 600, estufa de piso 500 a 900. El horno no lo usa. */
  width?: number;
  /** Solo nevera: punta de la cocina. Por defecto la escoge Handy. */
  side?: "left" | "right";
  /** Solo nevera: alto real en mm, de 1400 a 2100. Por defecto 1750. En los demás aparatos no se usa. */
  height?: number;
  /** Solo horno: en una torre junto a la nevera, a la altura de la vista, en vez de bajo el mesón. En los demás aparatos no se usa. */
  tower?: boolean;
}

/**
 * `tower` es cada una de las cajas apiladas de la torre del horno: no es bajo ni alto. `panel` es el costado de remate: un solo tablero que cierra la punta junto al lavavajillas.
 * `island` es un mueble de la isla: no es de la fila y solo va en `KitchenPlan.island`.
 */
export interface KitchenModule { name: string; role: "sink" | "stove" | "oven" | "drawers" | "base" | "upper" | "tower" | "panel" | "island"; offset: number; elevation: number; params: CabinetParams }
export interface KitchenAppliance { type: string; name: string; offset: number; elevation: number; params: { width: number; height: number; depth: number }; /** Ya estaba en el muro: no se coloca otra vez. */ existingId?: string }
/** Toma nueva de la cocina, con protección GFCI. `for` es el nombre del aparato al que sirve; las del mesón no lo llevan. */
export interface KitchenPoint { name: string; offset: number; height: number; for?: string }
export interface KitchenPlan {
  wall: WallSide; from: number; length: number; modules: KitchenModule[]; /** Aparatos nuevos y los que ya estaban dentro de la fila, por `offset`. */ appliances: KitchenAppliance[];
  /** Lo pedido que no se colocó, con su motivo: aparatos y, con `type: "island"`, la isla. */
  skipped: { type: KitchenApplianceType | "island"; reason: string }[]; /** Tomas nuevas, de izquierda a derecha: primero las de los aparatos y luego las del mesón. Vacío si no se pidieron. */ points: KitchenPoint[]; notes: string[];
  /** Cocina en L: el brazo del muro de giro, con sus módulos, aparatos y tomas. Este plan es el del muro seleccionado. */
  turn?: KitchenPlan;
  /** Cocina en L: la esquina (`side`, mirando el muro seleccionado desde dentro), el muro de giro y lo que se dice de la esquina. */
  corner?: { side: "left" | "right"; wall: WallSide; notes: string[] };
  /** La isla, si se pidió y cupo. */
  island?: KitchenIsland;
}

/**
 * La isla: muebles bajos en fila, sueltos en el cuarto, con un mesón propio de punta a punta. Le da la espalda al muro de enfrente (`wall`), a `gap` mm de él,
 * y mira hacia la fila. `from` y `width` dicen dónde queda medida en el muro de la cocina, desde su izquierda.
 */
export interface KitchenIsland {
  wall: WallSide; gap: number; from: number; width: number;
  /** Pasillo entre el frente del mesón de la fila y el del mesón de la isla. */
  aisle: number;
  /** Paso libre detrás de la isla, hasta lo primero que haya: el muro de enfrente, un mueble o una columna. */
  passage: number;
  /** De izquierda a derecha, mirando el muro de la cocina. Su `offset` se mide en `wall`, el muro de enfrente, como el de cualquier mueble apoyado en él. */
  modules: KitchenModule[];
  notes: string[];
}

/**
 * Medidas de costumbre: bajos de 90 cm de alto y 60 de fondo; altos de 70 x 35, a 1,5 m del piso.
 * Con aparatos: 25 mm de aire a cada lado de la nevera, 150 para que abra una puerta junto a lo que sobresale,
 * una sola puerta hasta 600 de ancho, 600 para el mueble del horno y 300 entre la nevera y la estufa.
 * Mueble puente: 50 mm de aire sobre la nevera, para que ventile, y 300 de alto o más.
 * Sin punto de gas, el mueble del horno es la zona de cocción: a 300 del módulo del lavaplatos o más, con un mueble de 600 en medio si cabe.
 */
export const KITCHEN = { baseHeight: 900, baseDepth: 600, upperHeight: 700, upperDepth: 350, upperElevation: 1500, sinkWidth: 800, stoveWidth: 600, maxModule: 800, minModule: 300, fridgeAir: 25, doorClear: 150, oneDoorMax: 600, ovenWidth: 600, heatGap: 300, bridgeAir: 50, bridgeMin: 300, cookGap: 300, cookBeside: 600 } as const;

const BOARD = 18, PLINTH = 100;
/** Franja junto al muro que ocupa la fila (bajos con su puerta) y la de los altos, como la cuenta el aviso door-swing: lo que barre una puerta ahí no es tramo libre. */
const ROW_SWING = KITCHEN.baseDepth + BOARD, UPPER_SWING = KITCHEN.upperDepth + BOARD;
/**
 * Torre del horno: tres cajas de 600 x 600 apiladas. Abajo una de 720 con zócalo y puertas; en medio una abierta de 660 con el horno dentro,
 * sobre una tabla de 18; arriba, si la cocina lleva altos, una con puertas hasta la tapa de los altos. Su toma va detrás del horno, a 1000 del piso.
 */
const TOWER = { width: 600, depth: 600, baseHeight: 720, ovenHeight: 660, outlet: 1000 } as const;
/** Luz bajo el mesón, plano de las puertas de los bajos y plano de las puertas de los altos. */
const UNDER = KITCHEN.baseHeight - BOARD, FRONT = KITCHEN.baseDepth + BOARD, UPPER_FRONT = KITCHEN.upperDepth + BOARD;
/** Márgenes con los que un mueble cuenta como puesto delante de un punto, a lo largo del muro y en altura: los mismos de los avisos. */
const COVER = 40, COVER_UP = 60;
const TYPES: readonly string[] = ["fridge", "dishwasher", "oven", "range"];
const WIDTHS: Partial<Record<KitchenApplianceType, [number, number]>> = { fridge: [500, 1000], dishwasher: [450, 600], range: [500, 900] };
/** Alto real de la nevera que se puede pedir. */
const FRIDGE_HEIGHT: [number, number] = [1400, 2100];
const SIDE = { left: "izquierda", right: "derecha" } as const;

type Side = "left" | "right";
type Skipped = KitchenPlan["skipped"][number];
type WallPoint = ElectricPoint & { offset: number };
interface Fixed { role: "sink" | "stove" | "oven" | "panel" | "corner"; offset: number; width: number }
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
    // El horno de la torre va a la altura de la vista: su toma, detrás de él.
    const height = a.type === "oven" && a.elevation >= TOWER.baseHeight ? TOWER.outlet : OUTLET_HEIGHT[a.type];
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

/** Lo que se dice cuando el mueble del horno es la zona de cocción. */
const COOK_NOTE = 'Bajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez.';
/** La misma nota cuando el punto de gas queda justo en el borde de la cocina, fuera de ella. */
const cookEdgeNote = (offset: number) => `Bajo horno: el punto de gas de ${offset} mm queda en el borde, fuera de la cocina. Por eso la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz y pide la cocina de modo que ese punto quede dentro.`;

const BRIDGE = "Puente nevera";
/** Avisos con los que un puente sí puede nacer, como cualquier alto: el de no perforar en la vertical de un punto y el de la puerta que no abre del todo junto a un muro o a un vecino. */
const BRIDGE_OK: readonly string[] = ["drill-band", "motion-collision"];
/** Por qué no se pone un puente, según el aviso con el que nacería. Si serían varios, se dice el primero de esta lista. */
const BRIDGE_WHY: Record<string, (i: WorldIssue) => string> = {
  "blocks-window": () => "taparía una ventana",
  "blocks-door": (i) => (/ tapa el paso /.test(i.message) ? "taparía un paso" : "taparía una puerta"),
  "hits-block": () => "hay una columna",
  "items-overlap": () => "ya hay otro mueble",
  "point-covered": (i) => `taparía ${i.message.match(/ tapa (.+?) del muro /)?.[1] ?? "un punto del muro"}`,
  "gas-enclosed": () => "encerraría un punto de gas",
  "door-clearance": () => "quedaría frente a una puerta",
  "door-swing": () => "quedaría donde abre una puerta",
  "tight-passage": () => "dejaría un paso muy angosto",
  "front-clearance": () => "quedaría frente a otro electrodoméstico",
};
const TOWER_NAME = "Torre de horno";
/** Costado de remate: el tablero que cierra la punta junto al lavavajillas cuando al otro lado no cabe un mueble de 300 que apoye el mesón. */
const END_PANEL = "Costado de remate";
const END_PANEL_NOTE = `${END_PANEL}: cierra la punta junto al lavavajillas y sostiene el mesón. Va del mismo tablero, fijado al piso con dos escuadras.`;
/** Avisos con los que el costado sí puede nacer: los de cualquier mueble de la fila. */
const END_PANEL_OK: readonly string[] = ["drill-band", "motion-collision"];
/** Avisos con los que la torre sí puede nacer: los de cualquier alto, y la toma que le falte al horno, que la cocina dice en su nota. */
const TOWER_OK: readonly string[] = [...BRIDGE_OK, "missing-connection"];
/** Cómo pedir el horno de siempre cuando la torre no cabe. La cocina ya está armada cuando se lee: primero se deshace. */
const TOWER_LOW = 'Si te sirve el horno bajo el mesón, deshaz y pide la cocina "con horno", sin torre.';
/** Las cajas de la torre, de abajo arriba, con su tapa en `top`: 2200 con la caja de arriba, 1380 sin ella. */
function towerBoxes(offset: number, top: number, hinge?: Side): KitchenModule[] {
  const box = { width: TOWER.width, depth: TOWER.depth, joinery: "minifix" as const }, up = TOWER.baseHeight + TOWER.ovenHeight;
  // Junto a un aparato que sobresale (la nevera), una sola puerta con la bisagra del otro lado, para que abra entera.
  const doors = hinge ? { doors: 1, ...(hinge === "right" ? { hingeSide: "right" as const } : {}) } : { doors: 2 };
  return [
    { name: "Torre · bajo", role: "tower", offset, elevation: 0, params: { ...box, height: TOWER.baseHeight, plinthHeight: PLINTH, ...doors, shelves: 1 } },
    { name: "Torre · horno", role: "tower", offset, elevation: TOWER.baseHeight, params: { ...box, height: TOWER.ovenHeight, doors: 0, shelves: 0 } },
    ...(top > up ? [{ name: "Torre · alto", role: "tower" as const, offset, elevation: up, params: { ...box, height: top - up, ...doors, shelves: 1 } }] : []),
  ];
}

/**
 * Cocina en L con esquinero ciego. Abajo, el esquinero mide 1000 y llega a la esquina; el brazo de giro arranca a 650 de ella (los 600 del fondo de sus bajos y 50 de holgura).
 * Arriba, el alto esquinero mide 700 y el brazo de giro arranca a 400 (los 350 de fondo de sus altos y 50). Cada esquinero queda ciego en lo que tapa el otro brazo con su holgura,
 * y su puerta va en el resto, con la bisagra del lado contrario a la esquina: así abre sin tocar los frentes del otro muro.
 */
const CORNER = { base: 1000, upper: 700, start: KITCHEN.baseDepth + 50, upStart: KITCHEN.upperDepth + 50 } as const;
const CORNER_BASE = "Bajo esquinero", CORNER_UPPER = "Alto esquinero";
/** Un brazo de la cocina en L: su tramo, en qué punta está la esquina, y qué tiene el otro brazo en ella. */
interface Arm {
  role: "main" | "turn"; end: Side; from: number; to: number;
  /** Brazo de giro: hay un alto del muro principal que llega a la esquina. */
  upper?: boolean;
  /** Brazo de giro: hasta dónde llega el mesón del muro principal, medido desde la esquina. */
  edge?: number;
}
const NO_DRAIN = 'No hay punto de lavaplatos en este tramo: todos los bajos salieron de puertas. Ponlo con "punto de lavaplatos a 1,5 m de la izquierda" y vuelve a pedir la cocina.';

/** Una nevera que lleva puente: el tramo del muro que ocupa el mueble y hasta dónde llega ella. Sin `name` es la nevera nueva del plan, y `asked` dice si su alto se pidió. */
interface Bridged { a: number; b: number; top: number; name?: string; asked?: boolean }

/**
 * Muebles puente: uno sobre cada nevera, con su base 50 mm por encima de ella y su tapa a la altura de la de los altos.
 * Cada uno se ensaya en una copia del mundo como va a quedar, con los muebles, los aparatos y las tomas del plan: si no le quedan 300 mm de alto
 * o nacería con un aviso que no sea de los de cualquier alto, no se pone y se dice por qué. No mueve nada de la cocina.
 */
function planBridges(world: World, room: Room, wired: Room, wall: WallSide, fridges: Bridged[], kitchen: KitchenModule[], fresh: KitchenAppliance[]): { modules: KitchenModule[]; said: string[]; turned: boolean } {
  const modules: KitchenModule[] = [], said: string[] = [];
  let turned = false; // algún puente quedó con una sola puerta por la torre
  /** Dos neveras del mismo nombre y del mismo alto dan la misma frase: se dice una vez. */
  const say = (note: string) => { if (!said.includes(note)) said.push(note); };
  const scratch: World = { ...world, rooms: world.rooms.map((r) => (r === room ? wired : r)), items: [...world.items] };
  // Lo que aquí no se pueda colocar tampoco se podrá al armar la cocina: ese error lo da `buildKitchen`.
  for (const m of kitchen) try { placeCabinet(scratch, { roomId: room.id, wall, offset: m.offset, elevation: m.elevation, name: m.name, params: m.params }); } catch { /* sigue sin ese mueble */ }
  for (const a of fresh) try { placeCabinet(scratch, { roomId: room.id, wall, offset: a.offset, elevation: a.elevation, name: a.name, params: a.params, appliance: { type: a.type } }); } catch { /* sigue sin ese aparato */ }
  /** Avisos del mundo de ensayo que no son de los de cualquier alto. */
  const issues = () => checkWorld(scratch).filter((i) => !BRIDGE_OK.includes(i.code));
  const top = KITCHEN.upperElevation + KITCHEN.upperHeight;
  let known: WorldIssue[] | undefined;
  for (const f of fridges.slice().sort((x, y) => x.a - y.a)) {
    const who = f.name ?? "la nevera", elevation = f.top + KITCHEN.bridgeAir, height = top - elevation, width = f.b - f.a;
    if (height < KITCHEN.bridgeMin) { say(`${BRIDGE}: sin poner. ${who.charAt(0).toUpperCase()}${who.slice(1)} llega a ${f.top} mm del piso y encima no quedan los ${KITCHEN.bridgeMin} mm que pide el mueble.`); continue; }
    // Una puerta hasta 500 de ancho y dos si es más ancho; de 1200 en adelante, una división por cada 1200, para que ninguna puerta pase de 600.
    const bays = Math.ceil(width / 1200);
    // Junto a la torre, que sale más que él, una sola puerta que abre hacia el otro lado, si su ancho lo deja. Más ancho, lleva sus dos puertas.
    const tower = (x: number, side: -1 | 1) => kitchen.some((m) => m.role === "tower" && m.elevation + m.params.height > elevation && (side < 0 ? m.offset + m.params.width === x : m.offset === x));
    const byL = tower(f.a, -1), byR = tower(f.b, 1), turn = byL !== byR && width <= KITCHEN.oneDoorMax;
    const params: CabinetParams = { width, height, depth: KITCHEN.upperDepth, doors: turn || width <= 500 ? 1 : 2 * bays, ...(turn && byL ? { hingeSide: "right" as const } : {}), ...(bays > 1 ? { dividers: bays - 1 } : {}), shelves: 0, joinery: "minifix" };
    let why: string | undefined;
    const before = scratch.items.length;
    try {
      known ??= issues();
      placeCabinet(scratch, { roomId: room.id, wall, offset: f.a, elevation, name: BRIDGE, params });
      // Avisos nuevos: los que no estaban antes de ponerlo, contando los repetidos.
      const now = issues(), left = known.map((i) => i.message);
      const born = now.filter((i) => { const k = left.indexOf(i.message); if (k >= 0) left.splice(k, 1); return k < 0; });
      const bad = Object.keys(BRIDGE_WHY).map((code) => born.find((i) => i.code === code)).find((i) => i) ?? born[0];
      if (bad) why = BRIDGE_WHY[bad.code]?.(bad) ?? "no cabe bien"; else known = now;
    } catch { why = "no se puede armar un mueble de esas medidas"; }
    if (why) { scratch.items.length = before; say(`${BRIDGE}: sin poner. Sobre ${who}, ${why}.`); continue; }
    modules.push({ name: BRIDGE, role: "upper", offset: f.a, elevation, params });
    if (turn) turned = true;
    say(`${BRIDGE}: queda a ${elevation} mm del piso, con ${KITCHEN.bridgeAir} mm de aire sobre ${who}${f.asked ? ` de ${f.top} mm` : ""}.${f.name ? "" : f.asked ? " Mide la tuya antes de cortar." : ' Mide la tuya antes de cortar: si es más alta, deshaz y pide la cocina con "nevera de 185 cm de alto" o "sin puente".'}`);
  }
  // Si no quedó ningún otro alto, la nota de que no hubo tramo para altos habla del resto del muro: el puente lo aclara.
  if (modules.length && !kitchen.some((m) => m.role === "upper")) said.push(`${BRIDGE}: ${modules.length > 1 ? "son los únicos altos" : "es el único alto"}. En el resto del muro no cupieron otros.`);
  return { modules, said, turned };
}

/** Calcula la cocina sin tocar el mundo. Lanza un error si el pedido no es válido o si en ese muro no cabe ni un módulo. Con `corner`, la cocina en L. */
export function planKitchen(world: World, opts: KitchenOptions): KitchenPlan {
  counterAsk(opts);
  const island = islandAsk(opts);
  const plan = opts.corner ? planCorner(world, opts) : planRow(world, opts);
  return island ? planIsland(world, opts, plan, island) : plan;
}

/** Pedido: un aparato por tipo, con anchos válidos. Se valida antes de mirar el muro. */
function wantedOf(opts: KitchenOptions): Map<KitchenApplianceType, KitchenApplianceOption> {
  const wanted = new Map<KitchenApplianceType, KitchenApplianceOption>();
  for (const a of opts.appliances ?? []) {
    if (!TYPES.includes(a.type)) throw new Error(`La cocina no acomoda "${a.type}". Acomoda: nevera (fridge), lavavajillas (dishwasher), horno (oven) y estufa de piso (range).`);
    const lim = WIDTHS[a.type];
    if (a.width !== undefined && lim && (a.width < lim[0] || a.width > lim[1])) throw new Error(`${APPLIANCES[a.type].label}: el ancho va de ${lim[0]} a ${lim[1]} mm; pediste ${a.width}.`);
    if (a.type === "fridge" && a.height !== undefined && !(a.height >= FRIDGE_HEIGHT[0] && a.height <= FRIDGE_HEIGHT[1])) throw new Error(`${APPLIANCES.fridge.label}: el alto va de ${FRIDGE_HEIGHT[0]} a ${FRIDGE_HEIGHT[1]} mm; pediste ${a.height}.`);
    if (!wanted.has(a.type)) wanted.set(a.type, a);
  }
  return wanted;
}

/** El mesón pedido: su material y las medidas de los calados, validados antes de mirar el muro. */
function counterAsk(opts: KitchenOptions): void {
  if (opts.countertop) countertopMaterial({ countertop: { material: opts.countertop.material } });
  for (const kind of ["sink", "cooktop"] as const) {
    const a = opts.cutouts?.[kind], lim = CUTOUT_LIMITS[kind];
    if (!a) continue;
    if (!(a.width >= lim.width[0] && a.width <= lim.width[1])) throw new Error(`${CUTOUT_NAME[kind]}: el ancho va de ${lim.width[0]} a ${lim.width[1]} mm; pediste ${a.width}.`);
    if (!(a.depth >= lim.depth[0] && a.depth <= lim.depth[1])) throw new Error(`${CUTOUT_NAME[kind]}: el fondo va de ${lim.depth[0]} a ${lim.depth[1]} mm; pediste ${a.depth}.`);
  }
}

/** El material del mesón de la cocina. */
const materialOf = (opts: KitchenOptions): CountertopMaterial => opts.countertop?.material ?? "melamine";
/** Lo que se agrega a los params del que lleva el mesón y de los que van debajo, según el material. Con melamina, nada: todo como siempre. */
const counterParams = (m: CountertopMaterial): { top: Pick<CountertopOptions, "material">; under: true | { material: CountertopMaterial } } => (m === "melamine" ? { top: {}, under: true } : { top: { material: m }, under: { material: m } });
/** Espesor del mesón de la cocina. */
const counterT = (m: CountertopMaterial) => (m === "melamine" ? BOARD : COUNTERTOPS[m].thickness);

/**
 * Calados y piezas de los mesones de una fila ya repartida en tramos: el del lavaplatos sobre su módulo y el de la estufa sobre el suyo
 * (o sobre el mueble del horno cuando es la zona de cocción). Van en los params del que lleva cada mesón. Devuelve las notas.
 * Un calado pedido que no cabe es un error con sus números; el de costumbre, si no cabe entero junto a una punta, se angosta, y si ni así, no se dibuja y se dice.
 */
function fitCounters(tramos: KitchenModule[][], opts: KitchenOptions, cook: (m: KitchenModule) => boolean): string[] {
  const mat = materialOf(opts), linear = mat === "melamine" ? undefined : COUNTERTOPS[mat];
  const notes: string[] = [], kinds = new Set<Cutout["kind"]>();
  const full = tramos.filter((t) => t.length);
  full.forEach((t) => {
    const carrier = t[0], c = carrier.params.countertop!, lead = c.lead ?? 0, span = c.span!, total = span + lead;
    const depth = frontDepth(carrier.params) + (c.overhang ?? 20);
    const holes: (Cutout & { module: KitchenModule; narrow?: boolean })[] = [];
    for (const m of t) {
      const kind: Cutout["kind"] | undefined = m.role === "sink" ? "sink" : m.role === "stove" || cook(m) ? "cooktop" : undefined;
      if (!kind) continue;
      const asked = opts.cutouts?.[kind], w = m.params.width, tb = m.params.boardThickness ?? BOARD, mx = m.offset - carrier.offset;
      const label = `${CUTOUT_NAME[kind]} de ${asked ? `${asked.width} x ${asked.depth}` : ""}`.trim();
      let { width: cw, depth: cd } = asked ?? defaultCutout(kind, w);
      if (asked && cw > w - 2 * tb) throw new Error(`${label}: no cabe entre los costados de su mueble. ${m.name} mide ${w} y entre sus costados quedan ${w - 2 * tb} mm: el calado puede medir hasta ${w - 2 * tb} de ancho.`);
      if (asked && CUTOUT.front + cd > depth - CUTOUT.margin) throw new Error(`${label}: no cabe de fondo. El mesón mide ${depth} y el calado va a ${CUTOUT.front} del frente y a ${CUTOUT.margin} o más del canto de atrás: puede medir hasta ${depth - 2 * CUTOUT.margin}.`);
      // Dónde puede ir: entre los costados del módulo y a 50 o más de las puntas del mesón. Centrado en el módulo si cabe así.
      const pad = asked ? tb : CUTOUT.side, lo = Math.max(mx + pad, -lead + CUTOUT.margin), hi = Math.min(mx + w - pad, span - CUTOUT.margin);
      if (hi - lo < cw) {
        if (asked) throw new Error(`${label}: no cabe. ${m.name} queda en la punta del mesón y el calado va a ${CUTOUT.margin} o más de ella: ahí caben ${Math.max(0, hi - lo)} mm de ancho.`);
        if (hi - lo < CUTOUT[kind].min) { notes.push(`${CUTOUT_NAME[kind]}: no lo dibujé. Sobre ${m.name}, junto a la punta del mesón, caben ${Math.max(0, hi - lo)} mm y el calado pide ${CUTOUT[kind].min} o más. Márcalo con la plantilla.`); continue; }
        cw = hi - lo;
      }
      const x = Math.min(Math.max(mx + Math.floor((w - cw) / 2), lo), hi - cw);
      holes.push({ kind, x, y: CUTOUT.front, width: cw, depth: cd, module: m, ...(!asked && cw < defaultCutout(kind, w).width ? { narrow: true } : {}) });
    }
    // Piezas: por metro, hasta el largo máximo del material, unidas sobre un costado y lejos de los calados. Si ni corriendo la unión se puede, el calado que estorba no se dibuja.
    let joints: number[] = [];
    if (linear && total > linear.maxLength) {
      const spots = t.flatMap((m) => [m.offset - carrier.offset, m.offset + m.params.width - carrier.offset]).map((u) => u + lead);
      let got = pickJoints(total, linear.maxLength, spots, holes.map((h) => [h.x + lead, h.x + lead + h.width]));
      while (!got && holes.length) {
        const ideal = Array.from({ length: Math.ceil(total / linear.maxLength) - 1 }, (_, i) => (total * (i + 1)) / Math.ceil(total / linear.maxLength) - lead);
        const k = holes.map((h, i) => ({ i, d: Math.min(...ideal.map((u) => Math.abs(h.x + h.width / 2 - u))) })).sort((a, b) => a.d - b.d)[0].i;
        const [h] = holes.splice(k, 1);
        notes.push(`${CUTOUT_NAME[h.kind]}: no lo dibujé. El mesón ${countertopWords(mat)} sale en piezas de hasta ${linear.maxLength} mm y la unión caería sobre él. Márcalo con la plantilla.`);
        got = pickJoints(total, linear.maxLength, spots, holes.map((x) => [x.x + lead, x.x + lead + x.width]));
      }
      joints = (got ?? []).map((u) => u - lead);
      const cuts = [-lead, ...joints, span], lens = cuts.slice(1).map((u, i) => u - cuts[i]);
      const onSide = joints.every((u) => spots.includes(u + lead));
      notes.push(`El mesón ${countertopWords(mat)}${full.length > 1 ? ` de ${total} mm` : ""} va en ${lens.length} piezas, de ${listed(lens)} mm: la pieza más larga que se vende mide ${linear.maxLength}.${onSide ? ` ${joints.length > 1 ? "Las uniones van" : "La unión va"} sobre el costado de un mueble.` : ""}`);
    }
    if (holes.length || joints.length) carrier.params = { ...carrier.params, countertop: { ...c, ...(holes.length ? { cutouts: holes.map((h) => ({ kind: h.kind, x: h.x, y: h.y, width: h.width, depth: h.depth })) } : {}), ...(joints.length ? { joints } : {}) } };
    // Las notas dicen dónde marcar: en la pieza que lleva el calado, desde su punta izquierda.
    const starts = [-lead, ...joints];
    for (const h of holes) {
      kinds.add(h.kind);
      const k = starts.filter((u) => u <= h.x).length - 1, at = h.x - starts[k];
      const where = joints.length ? `de la pieza ${k + 1} del mesón` : full.length > 1 ? `del tramo de ${total} mm` : "del mesón";
      const head = `${CUTOUT_NAME[h.kind]}: ${h.width} x ${h.depth} mm, a ${h.y} del frente y a ${at} de la punta izquierda ${where}.${h.narrow ? ` Es más angosto que los ${defaultCutout(h.kind, h.module.params.width).width} de costumbre, porque ${h.module.name} queda junto a la punta del mesón: revisa que ${h.kind === "sink" ? "tu lavaplatos quepa" : "tu estufa quepa"}.` : ""}`;
      notes.push(h.kind === "sink" ? `${head} Antes de cortar, confírmalo con la plantilla del lavaplatos.`
        : `${head} Es para una estufa de empotrar: antes de cortar, confírmalo con su plantilla.${h.module.role === "stove" ? " Si es de piso, quita ese módulo y deja el espacio." : ""}`);
    }
  });
  const templates = kinds.size > 1 ? "la plantilla del lavaplatos y la de la estufa" : kinds.has("sink") ? "la plantilla del lavaplatos" : "la plantilla de la estufa";
  if (linear && kinds.size) notes.push(linear.stone ? `En ${mat}, los calados los corta la tienda: lleva ${templates}.` : "En postformado, los calados se cortan en casa, como en melamina.");
  return notes;
}

/** Los aparatos que se apoyan en el muro y por los que la cocina puede pasar: los que ya estaban pegados a él, bajo el mesón. */
const throughOf = (world: World, room: Room, wall: WallSide) => world.items.filter((i) => i.roomId === room.id && i.kind === "appliance" && i.wall === wall && (i.gap ?? 0) <= 50 && i.elevation < KITCHEN.baseHeight);

/** La cocina en línea sobre un muro, o con `arm`, uno de los dos brazos de la cocina en L, con su tramo ya escogido. */
function planRow(world: World, opts: KitchenOptions, arm?: Arm): KitchenPlan {
  const room = getRoom(world, opts.roomId);
  const head: string[] = [], rest: string[] = [], pre: Skipped[] = [];
  const wanted = wantedOf(opts);

  // Tramo: se escoge como hoy y luego se extiende a través de los aparatos apoyados en este muro. El de un brazo de la L ya viene escogido.
  const through = throughOf(world, room, opts.wall);
  const runOpts = { height: KITCHEN.baseHeight, elevation: 0, minLength: KITCHEN.minModule, swingDepth: ROW_SWING };
  const runs = arm ? [] : freeWallRuns(world, room.id, runOpts).filter((r) => r.wall === opts.wall);
  const run = arm ? { wall: opts.wall, from: arm.from, to: arm.to, length: arm.to - arm.from } : opts.from !== undefined ? runs.find((r) => opts.from! >= r.from && opts.from! < r.to) : runs.slice().sort((a, b) => b.length - a.length)[0];
  if (!run) throw new Error(`En el ${WALL_NAMES[opts.wall]} de ${room.name} no hay un tramo libre de al menos ${KITCHEN.minModule} mm${opts.from !== undefined ? ` a partir de ${opts.from} mm` : ""}. Mueve lo que estorba o escoge otro muro.`);
  const view: World = through.length ? { ...world, items: world.items.filter((i) => !through.includes(i)) } : world;
  const wide = through.length && !arm ? freeWallRuns(view, room.id, runOpts).filter((r) => r.wall === opts.wall).find((r) => r.from <= run.from && r.to >= run.to) ?? run : run;
  const old: Slot[] = through.map((i): Slot => ({ kind: "old", type: i.appliance?.type ?? "", name: i.name, a: i.offset, b: i.offset + i.params.width, boxA: i.offset, boxB: i.offset + i.params.width, top: i.elevation + i.params.height, reach: (i.gap ?? 0) + i.params.depth, item: i }))
    .sort((x, y) => x.a - y.a);
  // Arranca en el tramo ancho solo si desde ahí alcanza a cubrir la cocina que hoy saldría; si no, donde hoy.
  const cap = (len: number) => Math.min(opts.length ?? Math.min(len, 4000), len);
  let from = arm ? arm.from : opts.from ?? (wide.from + cap(wide.to - wide.from) >= run.from + cap(run.to - run.from) ? wide.from : run.from);
  // La fila empieza y termina en un mueble: un aparato en la punta queda fuera, como vecino.
  for (let s: Slot | undefined; (s = old.find((o) => o.b > from && o.a - from < KITCHEN.minModule));) from = s.b;
  // Si el arranque pedido cae junto a un aparato y después de él ya no hay tramo, es el error de "no hay tramo", no una cocina de 0 mm.
  if (!arm && opts.from !== undefined && from !== opts.from && wide.to - from < KITCHEN.minModule) throw new Error(`En el ${WALL_NAMES[opts.wall]} de ${room.name} no hay un tramo libre de al menos ${KITCHEN.minModule} mm a partir de ${opts.from} mm. Mueve lo que estorba o escoge otro muro.`);
  if (!arm && opts.from !== undefined && from !== opts.from) rest.push(`La cocina arranca a ${from} mm de la izquierda, después de un electrodoméstico que ya estaba.`);
  const avail = wide.to - from;
  let length = arm ? avail : Math.min(opts.length ?? Math.min(avail, 4000), avail);
  let to = from + length;
  for (let s: Slot | undefined; (s = old.find((o) => o.a < to && o.b > from && (o.b > to || to - o.b < KITCHEN.minModule)));) to = s.a;
  length = to - from;
  // La nota va después del recorte: dice el largo que de verdad quedó, también cuando lo corta un aparato que ya estaba.
  if (!arm && opts.length && opts.length > length) head.push(`Pediste ${opts.length} mm y el tramo libre da ${length}: la cocina quedó de ${length} mm.`);
  if (length < KITCHEN.minModule) throw new Error(`Una cocina de ${length} mm no da ni para un módulo de ${KITCHEN.minModule}.`);
  const inRow = old.filter((s) => s.a >= from && s.b <= to);
  // En un brazo de la L, lo que queda de cada brazo fuera del esquinero. En el de giro, el esquinero del otro muro sobresale junto a su primer módulo, y su alto junto al primer alto:
  // sus puertas abren hacia el otro lado y el lavaplatos se aparta, como junto a un aparato que sobresale.
  const [rowLo, rowHi] = arm?.role === "main" ? (arm.end === "right" ? [from, to - CORNER.base] : [from + CORNER.base, to]) : [from, to];
  const wallLen = wallLength(room, opts.wall), at0 = (w: number) => (arm?.end === "right" ? wallLen - w : 0);
  const corners: Slot[] = arm?.role === "turn" ? [
    { kind: "old", type: "corner", name: CORNER_BASE, a: at0(FRONT), b: at0(FRONT) + FRONT, boxA: at0(FRONT), boxB: at0(FRONT) + FRONT, top: KITCHEN.baseHeight, reach: CORNER.base },
    ...(arm.upper ? [{ kind: "old" as const, type: "corner", name: CORNER_UPPER, a: at0(UPPER_FRONT), b: at0(UPPER_FRONT) + UPPER_FRONT, boxA: at0(UPPER_FRONT), boxB: at0(UPPER_FRONT) + UPPER_FRONT, top: KITCHEN.upperElevation + KITCHEN.upperHeight, reach: CORNER.upper }] : []),
  ] : [];
  old.push(...corners);

  // Neveras que no son de la fila y de las que el horno sin punto de gas también se aleja: la de un muro vecino que llega hasta la esquina, o una separada del muro que se mete en el fondo de los bajos.
  const strays = world.items.filter((i) => i.roomId === room.id && i.appliance?.type === "fridge" && i.elevation < KITCHEN.baseHeight && !through.includes(i)).map((i) => itemBox(room, i)).filter((box) => distanceToWall(room, opts.wall, box) < KITCHEN.baseDepth).map((box) => { const [a, b] = spanOnWall(room, opts.wall, box); return { a, b }; });

  // Puntos del muro: los que quedan detrás de un aparato que ya estaba son de ese aparato.
  const behind = (p: WallPoint) => old.some((s) => p.offset >= s.a && p.offset <= s.b);
  const wallPoints = (room.points ?? []).filter((p): p is WallPoint => p.wall === opts.wall && p.offset !== undefined);
  const onWall = wallPoints.filter((p) => p.offset > from && p.offset < to && !behind(p));
  const drain = onWall.find((p) => p.kind === "drain") ?? onWall.find((p) => p.kind === "water");
  const gas = onWall.find((p) => p.kind === "gas");

  // Lo pedido que ya está en el muro no se repite, y la estufa de piso ya trae horno: la pedida, o una que ya estaba dentro de la fila o tocándola.
  // Sin punto de gas en la fila, también la pedida que ya estaba en el muro aunque quede lejos: si no, el horno saldría como una segunda zona de cocción. Con gas, como siempre.
  const rangeAsked = wanted.has("range");
  for (const type of [...wanted.keys()]) {
    if (!through.some((i) => i.appliance?.type === type)) continue;
    pre.push({ type, reason: `${APPLIANCES[type].label}: ya está en este muro. Queda en su sitio.` });
    wanted.delete(type);
  }
  if (wanted.has("oven") && (wanted.has("range") || (rangeAsked && !gas) || old.some((s) => s.type === "range" && s.a <= to && s.b >= from))) { pre.push({ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }); wanted.delete("oven"); }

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
      if (!drain) said.push(NO_DRAIN);
      // En el brazo de giro, lo que queda entre la esquina y el primer módulo, si no da para un mueble, no se deja: el módulo de la estufa llega a la esquina
      // con su gas dentro, y el del lavaplatos, que tiene puertas, se corre para dejar un mueble de 300 junto a ella si su desagüe sigue a 150 mm o más de cada costado.
      if (arm?.role === "turn" && (arm.end === "left" ? lo === from : hi === to)) {
        const edge = arm.end === "left" ? lo : hi, gap = (f: Fixed) => (arm.end === "left" ? f.offset - edge : edge - f.offset - f.width);
        const near = fixed.slice().sort((x, y) => gap(x) - gap(y))[0];
        const g = near ? gap(near) : 0, others = fixed.filter((f) => f !== near);
        const fits = (at: number, w: number, p: WallPoint, seg: [number, number] | undefined, margin: number) => !!seg && at >= seg[0] && at + w <= seg[1] && p.offset >= at + margin && p.offset <= at + w - margin && !others.some((f) => cross(at, at + w, f.offset, f.offset + f.width));
        if (near && g > 0 && g < KITCHEN.minModule) {
          if (near.role === "stove" && gas) { const at = arm.end === "left" ? edge : edge - near.width; if (fits(at, near.width, gas, gs, 1)) near.offset = at; }
          else if (near.role === "sink" && drain) {
            // El mueble de 300 que queda junto a la esquina no puede tapar otro punto del muro (agua, gas, una toma, un interruptor): en el hueco de la regleta quedaba a la vista.
            const at = arm.end === "left" ? edge + KITCHEN.minModule : edge - KITCHEN.minModule - near.width, [z0, z1] = arm.end === "left" ? [edge, at] : [at + near.width, edge];
            const hides = wallPoints.some((p) => (p.height ?? 0) < KITCHEN.baseHeight + COVER_UP && p.offset > z0 - COVER && p.offset < z1 + COVER && !(p.offset >= at && p.offset <= at + near.width));
            if (!hides && fits(at, near.width, drain, ds, KITCHEN.doorClear)) near.offset = at;
          }
        }
      }
      return { fixed, said, shortGas: gs && stoveAt === undefined ? gs[1] - gs[0] : undefined };
    };

    // Nevera: en una punta.
    let lo = rowLo, hi = rowHi, fridgeSide: Side | undefined;
    const slots: Slot[] = inRow.map((s) => ({ ...s })); // huecos de la fila: los que estaban y los nuevos
    if (want.has("fridge")) {
      const spec = APPLIANCES.fridge, ask = want.get("fridge")!;
      const w = ask.width ?? spec.width, tallness = Math.round(ask.height ?? spec.height), slotW = w + 2 * KITCHEN.fridgeAir;
      const params = { width: w, height: tallness, depth: spec.depth };
      if (room.height < tallness) skip("fridge", `Nevera: sin colocar. Mide ${tallness} mm de alto y el cuarto ${room.height}.`);
      else if (rowHi - rowLo - slotW < KITCHEN.minModule) skip("fridge", `Nevera: sin colocar. Pide ${slotW} mm y ${arm?.role === "main" ? `fuera del esquinero quedan ${rowHi - rowLo}` : `la cocina mide ${rowHi - rowLo}`}: no quedaría ni un mueble de ${KITCHEN.minModule}.`);
      else {
        const base = anchors(rowLo, rowHi).fixed;
        const plugged = (side: Side) => !missingConnections(room, "fridge", boxAt((side === "left" ? rowLo : rowHi - slotW) + KITCHEN.fridgeAir, 0, params)).length;
        const sink0 = base.find((f) => f.role === "sink"), stove0 = base.find((f) => f.role === "stove");
        const cook = stove0 ? stove0.offset + stove0.width / 2 : inRow.filter((s) => s.type === "range").map((s) => (s.a + s.b) / 2)[0];
        // Punta natural: nevera, lavaplatos, estufa. Sin puntos, la derecha solo si es la única con toma cerca.
        const natural: Side = sink0 && cook !== undefined ? (cook > sink0.offset ? "left" : "right")
          : cook !== undefined ? (cook - rowLo < rowHi - cook ? "right" : "left")
            : sink0 ? (drain!.offset - rowLo <= rowHi - drain!.offset ? "left" : "right")
              : plugged("right") && !plugged("left") ? "right" : "left";
        const tall = freeWallRuns(view, room.id, { height: tallness, elevation: 0, swingDepth: ROW_SWING }).filter((r) => r.wall === opts.wall);
        const known = new Set(checkWorld(world).map((i) => i.message));
        const WHY: Record<string, string> = { "blocks-door": "taparía una puerta", "blocks-window": "taparía una ventana", "hits-block": "hay una columna", "items-overlap": "ya hay otro mueble", "door-clearance": "quedaría frente a una puerta", "door-swing": "quedaría donde abre una puerta" };
        /** Una punta no sirve por la primera razón que falle. */
        const probe = (side: Side): Try => {
          const a = side === "left" ? rowLo : rowHi - slotW, b = a + slotW;
          if (inRow.some((s) => cross(a, b, s.a, s.b))) return { why: "ya hay otro aparato" };
          if (!tall.some((r) => r.from <= a && r.to >= b)) return { why: "estorba una ventana, una puerta u otro mueble" };
          if (wallPoints.some((p) => (p.kind === "water" || p.kind === "drain" || p.kind === "gas") && p.offset >= a && p.offset <= b)) return { why: "quedaría encima de un punto de agua o de gas" };
          if (wallPoints.some((p) => p.kind === "switch" && p.offset > a + KITCHEN.fridgeAir - COVER && p.offset < b - KITCHEN.fridgeAir + COVER && (p.height ?? 0) < tallness + COVER_UP)) return { why: "taparía un interruptor" };
          const [l, h] = side === "left" ? [b, rowHi] : [rowLo, a];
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
            const trialFridge = placeCabinet(scratch, { roomId: room.id, wall: opts.wall, offset: a + KITCHEN.fridgeAir, params, appliance: { type: "fridge" } });
            // El aviso de puerta que abre se mira por el mueble: otro aparato con el mismo nombre puede traer ya el mismo texto.
            const bad = checkWorld(scratch).find((i) => WHY[i.code] && (i.code === "door-swing" ? i.itemId === trialFridge.id : !known.has(i.message)));
            if (bad) return { why: WHY[bad.code] };
          } catch { return { why: "no cabe en el cuarto" }; }
          return { a, l, h };
        };
        // En un brazo de la L, solo en la punta libre: en la esquina va el esquinero.
        const first = arm ? other(arm.end) : ask.side ?? natural, order = arm ? [first] : [first, other(first)];
        const tries = order.map(probe), k = tries.findIndex((t) => t.why === undefined), pick = tries[k];
        if (!pick || pick.why !== undefined) skip("fridge", `Nevera: sin colocar. ${tries.length < 2 ? `En la punta libre, ${tries[0].why}` : tries[0].why === tries[1].why ? `En las dos puntas, ${tries[0].why}` : `A la ${SIDE[order[0]]}, ${tries[0].why}. A la ${SIDE[order[1]]}, ${tries[1].why}`}. Ponla en otro muro: clic en el muro y escribe "nevera". O deshaz, ponla primero en este muro y pide la cocina otra vez.`);
        else {
          fridgeSide = order[k];
          if (k > 0) notes.push(`Nevera: a la ${SIDE[order[0]]}, ${tries[0].why}. Va a la ${SIDE[order[1]]}.`);
          appliances.push({ type: "fridge", name: spec.label, offset: pick.a + KITCHEN.fridgeAir, elevation: 0, params });
          slots.push({ kind: "new", type: "fridge", name: spec.label, a: pick.a, b: pick.a + slotW, boxA: pick.a + KITCHEN.fridgeAir, boxB: pick.a + slotW - KITCHEN.fridgeAir, top: tallness, reach: spec.depth });
          [lo, hi] = [pick.l, pick.h];
        }
      }
    }

    // Horno de torre: junto a la nevera nueva, del lado de la fila; sin ella, en la punta más lejana del lavaplatos, y sin lavaplatos a la derecha.
    // Si ahí no sirve, en la otra punta. Para la fila es un hueco alto: la cocina sigue en lo que queda, sin mesón ni altos sobre ella.
    let tower: { a: number; top: number } | undefined, edgeFridge = fridgeSide;
    if (want.get("oven")?.tower) {
      const up = TOWER.baseHeight + TOWER.ovenHeight, top = opts.uppers !== false && KITCHEN.upperElevation + KITCHEN.upperHeight <= room.height ? KITCHEN.upperElevation + KITCHEN.upperHeight : up;
      if (room.height < top) skip("oven", `Horno de torre: sin colocar. La torre mide ${top} mm de alto y el cuarto ${room.height}. ${TOWER_LOW}`);
      else if (hi - lo - TOWER.width < KITCHEN.minModule) skip("oven", `Horno de torre: sin colocar. La torre pide ${TOWER.width} mm y un mueble de ${KITCHEN.minModule} a su lado, y ${fridgeSide ? "junto a la nevera " : ""}quedan ${hi - lo} mm. ${TOWER_LOW}`);
      else {
        const base = anchors(lo, hi, fridgeSide).fixed, sink0 = base.find((f) => f.role === "sink"), stove0 = base.find((f) => f.role === "stove");
        const mid = sink0 ? sink0.offset + sink0.width / 2 : drain?.offset;
        const first: Side = arm ? other(arm.end) : fridgeSide ?? (mid !== undefined && mid - lo > hi - mid ? "left" : "right");
        const tall = freeWallRuns(view, room.id, { height: top, elevation: 0, swingDepth: ROW_SWING }).filter((r) => r.wall === opts.wall);
        // Ensayo en una copia del mundo con la nevera nueva: los avisos con los que nacería la torre.
        const cold = appliances.find((x) => x.type === "fridge"), trial: World = { ...world, items: [...world.items] };
        if (cold) try { placeCabinet(trial, { roomId: room.id, wall: opts.wall, offset: cold.offset, elevation: 0, name: cold.name, params: cold.params, appliance: { type: "fridge" } }); } catch { /* la nevera ya se ensayó sola */ }
        const known = checkWorld(trial).map((i) => i.message), count = trial.items.length;
        /** Una punta no sirve por la primera razón que falle. */
        const probe = (side: Side): Try => {
          const a = side === "left" ? lo : hi - TOWER.width, b = a + TOWER.width;
          if (inRow.some((s) => cross(a, b, s.a, s.b))) return { why: "ya hay otro aparato" };
          if (!tall.some((r) => r.from <= a && r.to >= b)) return { why: "estorba una ventana, una puerta u otro mueble" };
          if (wallPoints.some((p) => (p.kind === "water" || p.kind === "drain" || p.kind === "gas") && p.offset > a - COVER && p.offset < b + COVER && (p.height ?? 0) < top + COVER_UP)) return { why: "quedaría encima de un punto de agua o de gas" };
          const [l, h] = side === "left" ? [b, hi] : [lo, a];
          const fx = anchors(l, h, fridgeSide && fridgeSide !== side ? fridgeSide : undefined).fixed;
          if (sink0 && !fx.some((f) => f.role === "sink")) return { why: "deja sin sitio el módulo del lavaplatos" };
          if (stove0 && !fx.some((f) => f.role === "stove")) return { why: "deja sin sitio el módulo de la estufa" };
          let why: string | undefined;
          try {
            for (const m of towerBoxes(a, top)) placeCabinet(trial, { roomId: room.id, wall: opts.wall, offset: m.offset, elevation: m.elevation, name: m.name, params: m.params });
            const oven = placeCabinet(trial, { roomId: room.id, wall: opts.wall, offset: a + BOARD, elevation: TOWER.baseHeight + BOARD, name: APPLIANCES.oven.label, params: { width: TOWER.width - 2 * BOARD, height: APPLIANCES.oven.height, depth: APPLIANCES.oven.depth }, appliance: { type: "oven" } });
            // Avisos nuevos: los que no estaban antes de ponerla, contando los repetidos.
            const left = [...known], born = checkWorld(trial).filter((i) => { const k = left.indexOf(i.message); if (k >= 0) left.splice(k, 1); return k < 0 && !TOWER_OK.includes(i.code); });
            const bad = Object.keys(BRIDGE_WHY).map((code) => born.find((i) => i.code === code)).find((i) => i) ?? born[0];
            // Un punto con su nombre de siempre ("Toma", "Interruptor") se dice con su artículo: "taparía una toma".
            if (bad) why = bad.code === "front-clearance" && bad.itemId === oven.id ? `algo quedaría a menos de ${APPLIANCES.oven.clearance} mm de la puerta del horno` : (BRIDGE_WHY[bad.code]?.(bad) ?? "no cabe bien").replace(/^taparía (toma|interruptor|punto de datos)$/, (_, n: string) => `taparía ${n === "toma" ? "una" : "un"} ${n}`);
          } catch { why = "no cabe en el cuarto"; }
          trial.items.length = count;
          return why ? { why } : { a, l, h };
        };
        const order = arm ? [first] : [first, other(first)], tries = order.map(probe), k = tries.findIndex((t) => t.why === undefined), pick = tries[k];
        if (!pick || pick.why !== undefined) skip("oven", `Horno de torre: sin colocar. ${tries.length < 2 ? `En la punta libre, ${tries[0].why}` : tries[0].why === tries[1].why ? `En las dos puntas, ${tries[0].why}` : `A la ${SIDE[order[0]]}, ${tries[0].why}. A la ${SIDE[order[1]]}, ${tries[1].why}`}. ${TOWER_LOW}`);
        else {
          if (k > 0) notes.push(`${TOWER_NAME}: a la ${SIDE[order[0]]}, ${tries[0].why}. Va a la ${SIDE[order[1]]}.`);
          tower = { a: pick.a, top };
          appliances.push({ type: "oven", name: APPLIANCES.oven.label, offset: pick.a + BOARD, elevation: TOWER.baseHeight + BOARD, params: { width: TOWER.width - 2 * BOARD, height: APPLIANCES.oven.height, depth: APPLIANCES.oven.depth } });
          // No sobresale del frente de los bajos: el vecino conserva sus puertas. Los altos sí la tienen al lado.
          slots.push({ kind: "new", type: "tower", name: TOWER_NAME, a: pick.a, b: pick.a + TOWER.width, boxA: pick.a, boxB: pick.a + TOWER.width, top, reach: FRONT });
          if (order[k] === fridgeSide) edgeFridge = undefined;
          [lo, hi] = [pick.l, pick.h];
        }
      }
    }

    // Módulos que mandan.
    const { fixed, said, shortGas } = anchors(lo, hi, edgeFridge);
    notes.push(...said);
    // El esquinero, en la punta de la esquina del muro principal: llega hasta ella.
    if (arm?.role === "main") fixed.push({ role: "corner", offset: arm.end === "right" ? to - CORNER.base : from, width: CORNER.base });
    const sink = fixed.find((f) => f.role === "sink");
    let stove = fixed.find((f) => f.role === "stove");
    const stops = () => [...slots.map((s) => ({ a: s.a, b: s.b, cab: false, top: s.top })), ...fixed.map((f) => ({ a: f.offset, b: f.offset + f.width, cab: true, top: KITCHEN.baseHeight }))];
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

    let capped: Slot | undefined; // el lavavajillas que va con su costado de remate
    // Lavavajillas: pegado al módulo del lavaplatos, con un mueble al otro lado que apoye el mesón.
    // Si en ningún lado queda ese mueble, en la punta: con un costado de remate al otro lado, que cierra y sostiene el mesón.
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
        let a = probe(first) ?? probe(other(first));
        if (a === undefined) {
          /** Costado de remate: cabe el lavavajillas, después de él hay sitio para el tablero, y lo que sobra hasta la punta o hasta un aparato alto es menos que un mueble. Se ensaya en una copia del mundo: no puede nacer con avisos nuevos. */
          const withPanel = (side: Side): number | undefined => {
            const x = side === "left" ? sink.offset - w : sink.offset + sink.width, y = x + w;
            if (x < lo || y > hi || st.some((s) => cross(x, y, s.a, s.b))) return undefined;
            const next = side === "left" ? st.filter((s) => s.b <= x).sort((p, q) => q.b - p.b)[0] : st.filter((s) => s.a >= y).sort((p, q) => p.a - q.a)[0];
            const free = side === "left" ? x - (next ? next.b : lo) : (next ? next.a : hi) - y;
            // Cierra contra la punta de la fila o contra un aparato alto (nevera, torre). Junto a una estufa de piso, una lavadora u otro aparato bajo no: el mesón seguiría y la fila cambiaría.
            if (next && (next.cab || next.top <= KITCHEN.baseHeight)) return undefined;
            // En el brazo de giro, la punta de la esquina no es punta: ahí va la regleta junto al esquinero.
            if (!next && arm?.role === "turn" && side === arm.end) return undefined;
            if (free < BOARD || free >= KITCHEN.minModule) return undefined;
            const at = side === "left" ? x - BOARD : y, trial: World = { ...world, items: [...world.items] };
            try { placeCabinet(trial, { roomId: room.id, wall: opts.wall, offset: x, name: spec.label, params: { width: w, height: spec.height, depth: spec.depth }, appliance: { type: "dishwasher" } }); } catch { /* se ensaya sin él */ }
            const known = checkWorld(trial).map((i) => i.message);
            try { placeCabinet(trial, { roomId: room.id, wall: opts.wall, offset: at, name: END_PANEL, params: { width: BOARD, height: KITCHEN.baseHeight, depth: FRONT, panelOnly: true } }); } catch { return undefined; }
            const born = checkWorld(trial).filter((i) => { const k = known.indexOf(i.message); if (k >= 0) known.splice(k, 1); return k < 0; });
            return born.some((i) => !END_PANEL_OK.includes(i.code)) ? undefined : at;
          };
          for (const side of [first, other(first)]) {
            const at = withPanel(side);
            if (at === undefined) continue;
            a = side === "left" ? at + BOARD : sink.offset + sink.width;
            fixed.push({ role: "panel", offset: at, width: BOARD });
            notes.push(END_PANEL_NOTE);
            break;
          }
        }
        if (a === undefined) skip("dishwasher", `Lavavajillas: sin colocar. Pide ${w} mm junto al lavaplatos y un mueble de ${KITCHEN.minModule} al otro lado, para apoyar el mesón. Hay ${L} mm a la izquierda del lavaplatos y ${R} a la derecha.`);
        else {
          appliances.push({ type: "dishwasher", name: spec.label, offset: a, elevation: 0, params: { width: w, height: spec.height, depth: spec.depth } });
          slots.push({ kind: "new", type: "dishwasher", name: spec.label, a, b: a + w, boxA: a, boxB: a + w, top: spec.height, reach: spec.depth });
          if (fixed.some((f) => f.role === "panel")) capped = slots[slots.length - 1];
        }
      }
    }

    // Horno: en su propio módulo. Con punto de gas va pegado al de la estufa, que sigue abierto y con la válvula a la mano.
    // Sin punto de gas, su mueble es la zona de cocción: la estufa eléctrica va encima.
    let hob: Fixed | undefined; // el mueble del horno, cuando la estufa va encima
    let wetNote: string | undefined; // si quedó delante de un punto de agua porque no cupo en otro sitio
    if (want.has("oven") && !want.get("oven")!.tower) {
      const spec = APPLIANCES.oven, w = KITCHEN.ovenWidth;
      let a: number | undefined;
      if (stove) {
        const st = stops(), at = stove;
        const probe = (side: Side) => { const a = side === "left" ? at.offset - w : at.offset + at.width; return a >= lo && a + w <= hi && !st.some((s) => cross(a, a + w, s.a, s.b)) && segments(lo, hi).some(([x, y]) => a >= x && a + w <= y) ? a : undefined; };
        const [L, R] = freeBeside(at);
        // Lado preferido: el contrario al lavaplatos; sin lavaplatos, el de más espacio.
        const first: Side = sink ? (sink.offset < at.offset ? "right" : "left") : R >= L ? "right" : "left";
        a = probe(first) ?? probe(other(first));
        if (a === undefined) skip("oven", `Horno: sin colocar. Pide ${w} mm junto al módulo de la estufa. Hay ${L} mm a la izquierda y ${R} a la derecha.`);
      } else if (gas) skip("oven", "Horno: sin colocar. Va junto al módulo de la estufa y aquí no salió.");
      else {
        // Tramos libres de la fila, y de qué se aleja: 300 mm del módulo del lavaplatos y de cualquier nevera, nueva o que ya estaba.
        // `extra` suma paradas: lo que queda frente a la puerta del horno y, si se puede evitar, los puntos de agua y desagüe de la fila.
        const tramos = (extra: { a: number; b: number }[]) => {
          const out: [number, number][] = [];
          let c = lo;
          for (const s of [...stops(), ...strays, ...extra].sort((x, y) => x.a - y.a)) { if (s.b <= lo || s.a >= hi) continue; if (s.a > c) out.push([c, s.a]); c = Math.max(c, s.b); }
          if (c < hi) out.push([c, hi]);
          return out;
        };
        const free = tramos([]);
        // Frente a la puerta: un mueble, un aparato o una columna del cuarto a menos de 800 mm del frente del horno, a su altura. Como parada, tapa los sitios donde el horno lo tendría delante en 50 mm o más.
        const oven = { width: w - 2 * BOARD, height: spec.height, depth: spec.depth }, probe = boxAt(lo + BOARD, PLINTH + BOARD, oven);
        const fronts = [...world.items.filter((i) => i.roomId === room.id).map((i) => ({ name: i.name, box: itemBox(room, i) })), ...(room.blocks ?? []).map((b) => ({ name: b.name, box: blockBox(room, b) }))]
          .filter((o) => o.box.max[1] > probe.min[1] && o.box.min[1] < probe.max[1])
          .filter((o) => { const d = distanceToWall(room, opts.wall, o.box) - spec.depth; return d >= -1 && d < spec.clearance; })
          .map((o) => { const [o0, o1] = spanOnWall(room, opts.wall, o.box), p = o0 + BOARD + 49, q = o1 - BOARD - 49; return { name: o.name, a: Math.min(p, (o0 + o1) / 2), b: Math.max(q, (o0 + o1) / 2), wide: o1 - o0 >= 50 }; })
          .filter((o) => o.wide);
        // Puntos de agua y desagüe bajo el mesón que no quedan dentro de otro módulo o aparato: el horno no va delante de ellos si hay otro sitio.
        const wet = wallPoints.filter((p) => (p.kind === "water" || p.kind === "drain") && (p.height ?? 0) < KITCHEN.baseHeight + COVER_UP && !behind(p) && !stops().some((s) => p.offset >= s.a && p.offset <= s.b))
          .map((p) => ({ a: p.offset - COVER, b: p.offset + COVER, p }));
        const cold = [...[...old, ...slots.filter((s) => s.kind === "new")].filter((s) => s.type === "fridge").map((s) => ({ a: s.a, b: s.b })), ...strays];
        const away = [...(sink ? [{ a: sink.offset, b: sink.offset + sink.width, gap: KITCHEN.cookGap }] : []), ...cold.map((s) => ({ ...s, gap: KITCHEN.heatGap }))];
        const center = (s: { a: number; b: number }) => (s.a + s.b) / 2, long = ([x, y]: [number, number]) => y - x;
        /** Sitio en un tramo libre: a `gap` mm de su extremo `near`, o lo más cerca de eso que respete las distancias. */
        const spot = ([x, y]: [number, number], near: Side, gap: number): number | undefined => {
          const min = Math.max(x, ...away.filter((s) => center(s) < (x + y) / 2).map((s) => s.b + s.gap)), max = Math.min(y - w, ...away.filter((s) => center(s) >= (x + y) / 2).map((s) => s.a - s.gap - w));
          if (max < min) return undefined;
          const slack = y - x - w, [u0, u1] = near === "left" ? [min - x, max - x] : [y - w - max, y - w - min];
          let u = Math.min(Math.max(gap, u0), u1);
          // Si al otro lado sobraría menos de un módulo, el horno se corre hasta el final y el mueble de este lado crece. Hacia una nevera no se corre.
          if (slack - u > 0 && slack - u < KITCHEN.minModule && u >= KITCHEN.minModule && u1 >= slack) u = slack;
          return near === "left" ? x + u : y - w - u;
        };
        /** El sitio según las reglas de lado, en los tramos que se le den. */
        let find: (ts: [number, number][]) => number | undefined;
        let none: string;
        if (sink) {
          // Del lavaplatos hacia afuera, en el primer tramo donde quepa: pegado al lavavajillas, o dejando un mueble de 600 junto al lavaplatos, o de 300 a 599 si no da para tanto.
          const edge = { left: sink.offset, right: sink.offset + sink.width };
          const split = (ts: [number, number][]): Record<Side, [number, number][]> => ({ left: ts.filter(([, y]) => y <= edge.left).reverse(), right: ts.filter(([x]) => x >= edge.right) });
          const sides = split(free);
          const most = (side: Side) => Math.max(0, ...sides[side].map(long)), sum = (side: Side) => sides[side].reduce((n, t) => n + long(t), 0);
          // Lado preferido: el contrario a la nevera (nevera, lavaplatos, cocción); sin nevera, o con una a cada lado, el de más espacio libre.
          const fl = cold.some((s) => center(s) < center(away[0])), fr = cold.some((s) => center(s) > center(away[0]));
          const first: Side = fl !== fr ? (fl ? "right" : "left") : sum("right") >= sum("left") ? "right" : "left";
          find = (ts) => { const by = split(ts); let x: number | undefined; for (const side of [first, other(first)]) for (const t of by[side]) x ??= spot(t, other(side), t[side === "right" ? 0 : 1] === edge[side] ? KITCHEN.cookBeside : 0); return x; };
          none = `Horno: sin colocar. Pide ${w} mm, a ${KITCHEN.cookGap} o más del lavaplatos${cold.length ? " y de la nevera" : ""}. Hay ${most("left")} mm libres a la izquierda del lavaplatos y ${most("right")} a la derecha.`;
        } else {
          // Sin lavaplatos: hacia la punta contraria a la nevera; sin nevera, o con una a cada lado, hacia la derecha. Deja un mueble de 300 en esa punta si el tramo da para eso y para otro al otro lado.
          const fl = cold.some((s) => center(s) < (from + to) / 2), fr = cold.some((s) => center(s) > (from + to) / 2);
          const end: Side = fr && !fl ? "left" : "right";
          find = (ts) => { let x: number | undefined; for (const t of end === "right" ? ts.slice().reverse() : ts) x ??= spot(t, end, long(t) >= w + 2 * KITCHEN.minModule ? KITCHEN.minModule : 0); return x; };
          none = `Horno: sin colocar. Pide ${w} mm${cold.length ? `, a ${KITCHEN.heatGap} o más de la nevera` : ""}. El tramo libre más largo mide ${Math.max(0, ...free.map(long))} mm.`;
        }
        // Primero sin quedar delante de un punto de agua; si así no cabe, delante, y la nota lo dice. Nunca con algo frente a la puerta.
        a = (wet.length ? find(tramos([...fronts, ...wet])) : undefined) ?? find(tramos(fronts));
        if (a === undefined) {
          const at = fronts.length ? find(free) : undefined, by = at === undefined ? undefined : fronts.find((f) => cross(at, at + w, f.a, f.b));
          skip("oven", by ? `Horno: sin colocar. Donde cabe, ${by.name} quedaría a menos de ${spec.clearance} mm de su frente y la puerta no abriría.` : none);
        } else {
          hob = { role: "oven", offset: a, width: w };
          const wetHit = wet.find((x) => cross(a!, a! + w, x.a, x.b));
          if (wetHit) wetNote = `Bajo horno: queda delante del ${wetHit.p.kind === "drain" ? "desagüe" : "punto de agua"} de ${wetHit.p.offset} mm. No cupo en otro sitio.`;
        }
      }
      if (a !== undefined) {
        fixed.push(hob ?? { role: "oven", offset: a, width: w });
        appliances.push({ type: "oven", name: spec.label, offset: a + BOARD, elevation: PLINTH + BOARD, params: { width: w - 2 * BOARD, height: spec.height, depth: spec.depth } });
        ovenNote = true;
      }
    }

    // Fila de bajos: fijos y huecos en orden, y relleno entre ellos.
    const rowEls = [...fixed.map((f) => ({ a: f.offset, b: f.offset + f.width, fixed: f, slot: undefined })), ...slots.map((s) => ({ a: s.a, b: s.b, fixed: undefined, slot: s }))].sort((x, y) => x.a - y.a);
    const proud = [...old, ...slots.filter((s) => s.kind === "new")];
    const near = (s: Slot, x: number, dir: -1 | 1) => (dir < 0 ? s.boxB <= x && x - s.boxB < KITCHEN.doorClear : s.boxA >= x && s.boxA - x < KITCHEN.doorClear);
    const proudNear = (x: number, dir: -1 | 1) => proud.some((s) => s.reach > FRONT && near(s, x, dir));
    const base = { height: KITCHEN.baseHeight, depth: KITCHEN.baseDepth, joinery: "minifix" as const, plinthHeight: PLINTH };
    const modules: KitchenModule[] = [];
    let plain = 0, turned = false, towerTurn = false, bare = false, gasOpen = false, cornerTurn = false;
    const isCook = (e?: typeof rowEls[number]) => !!e && (e.fixed ? e.fixed.role === "stove" || e.fixed.role === "oven" : e.slot.type === "range");
    /** Puertas del módulo que toca un aparato que sobresale: una sola, con la bisagra al otro lado; entre dos, ninguna. `byCorner`: lo que sobresale es el esquinero del otro muro. */
    const doorsFor = (w: number, touchL: boolean, touchR: boolean, byCorner = false): Pick<CabinetParams, "doors" | "hingeSide"> => {
      if (touchL && touchR) { bare = true; return { doors: 0 }; }
      if (touchL || touchR) { if (byCorner) cornerTurn = true; else turned = true; }
      return touchL ? { doors: 1, hingeSide: "right" } : touchR ? { doors: 1 } : { doors: w <= 500 ? 1 : 2 };
    };
    // En una fila con aparatos, un punto de gas o de agua puede quedar donde no cabe su módulo, o al borde del relleno vecino: ese módulo se acomoda a él.
    // El lavavajillas con su costado no corre ningún módulo de su punto: no cuenta.
    const service = slots.some((s) => s !== capped) || fixed.some((f) => f.role === "oven") ? wallPoints.filter((p) => (p.kind === "gas" || p.kind === "drain" || p.kind === "water") && (p.height ?? 0) < KITCHEN.baseHeight + COVER_UP) : [];
    const over = (x: number, w: number, kinds: string[]) => service.filter((p) => kinds.includes(p.kind) && p.offset > x - COVER && p.offset < x + w + COVER);
    /** `stoveSide` dice de qué lado del tramo queda la estufa, para poner ahí la cajonera. */
    const fill = (start: number, end: number, stoveSide: "before" | "after" | null) => {
      const gap = end - start;
      if (gap <= 0) return;
      if (gap < KITCHEN.minModule) { notes.push(`Queda un remate de ${gap} mm a ${start} mm de la izquierda: se tapa con una regleta del mismo tablero.`); return; }
      const proudL = proudNear(start, -1), proudR = proudNear(end, 1);
      // Lo que sobresale junto a una punta es solo el esquinero: la nota es la suya.
      const onlyCorner = (x: number, dir: -1 | 1) => !proud.some((s) => s.type !== "corner" && s.reach > FRONT && near(s, x, dir));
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
          : { name: `Bajo ${++plain}`, role: "base", offset: x, elevation: 0, params: { ...base, width: w, ...(open ? { doors: 0 } : doorsFor(w, proudL && i === 0, proudR && i === all.length - 1, (proudL && i === 0 && onlyCorner(start, -1)) || (proudR && i === all.length - 1 && onlyCorner(end, 1)))), shelves: noShelf ? 0 : 1 } });
        x += w;
      });
    };
    let cursor = from, prev: typeof rowEls[number] | undefined;
    for (const e of rowEls) {
      fill(cursor, e.a, isCook(e) ? "after" : isCook(prev) ? "before" : null);
      const f = e.fixed;
      if (f) modules.push(f.role === "sink"
        ? { name: "Bajo lavaplatos", role: "sink", offset: f.offset, elevation: 0, params: { ...base, width: f.width, doors: 2, shelves: 0 } }
        // El costado: de pie, del piso al mesón y al ras de los frentes.
        : f.role === "panel" ? { name: END_PANEL, role: "panel", offset: f.offset, elevation: 0, params: { width: f.width, height: KITCHEN.baseHeight, depth: FRONT, panelOnly: true } }
        // El esquinero: ciego del lado de la esquina, una puerta en el resto con la bisagra del otro lado, y una repisa.
        : f.role === "corner" ? { name: CORNER_BASE, role: "base", offset: f.offset, elevation: 0, params: { ...base, width: f.width, doors: 1, ...(arm!.end === "left" ? { hingeSide: "right" as const } : {}), blind: { side: arm!.end, width: CORNER.start }, shelves: 1 } }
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
    // Lo que cabe bajo el mesón: hasta su cara de abajo, que depende de lo que él mide.
    const mat = materialOf(opts), cp = counterParams(mat);
    const under = (s: Slot) => s.top <= KITCHEN.baseHeight - counterT(mat) && s.reach <= FRONT;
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
      t.forEach((m, i) => { m.params = i === 0 ? { ...m.params, countertop: { span, ...cp.top } } : { ...m.params, underCountertop: cp.under }; });
      return span;
    });
    // En el brazo de giro, el mesón que llega a la esquina sigue hasta el canto del mesón del otro muro, para unirse a tope con él.
    if (arm?.role === "turn" && arm.edge !== undefined) {
      const full = tramos.filter((t) => t.length), k = arm.end === "left" ? 0 : full.length - 1, t = full[k];
      const tip = arm.end === "left" ? line[0] : line[line.length - 1];
      if (t && tip?.m && t.includes(tip.m)) {
        const extra = arm.end === "left" ? tip.m.offset - arm.edge : wallLen - arm.edge - tip.m.offset - tip.m.params.width;
        if (extra > 0) {
          const c = t[0].params.countertop!;
          t[0].params = { ...t[0].params, countertop: arm.end === "left" ? { ...c, lead: extra } : { ...c, span: c.span! + extra } };
          spans[k] += extra;
        }
      }
    }
    // Las cajas de la torre entran en la fila después del mesón, que no pasa por ella.
    if (tower) {
      const pl = proudNear(tower.a, -1), pr = proudNear(tower.a + TOWER.width, 1), hinge: Side | undefined = pl !== pr ? (pl ? "right" : "left") : undefined;
      if (hinge) turned = true;
      modules.push(...towerBoxes(tower.a, tower.top, hinge)); modules.sort((a, b) => a.offset - b.offset);
    }
    // Calados y piezas del mesón, con su largo ya completo.
    const counterNotes = fitCounters(tramos, opts, (m) => !!hob && m.role === "oven" && m.offset === hob.offset);
    if (spans.length > 1) notes.push(`El mesón va en ${spans.length} tramos: ${spans.length > 2 ? `${spans.slice(0, -1).join(", ")} y ${spans[spans.length - 1]}` : spans.join(" y ")} mm.`);
    if (mat === "melamine") for (const span of spans) if (span > 2440) notes.push(spans.length > 1 ? `El tramo de ${span} mm no sale de un tablero de 2,44 m: se hace con unión, o se compra postformado o en piedra por metro.` : `El mesón mide ${span} mm y no sale de un tablero de 2,44 m: se hace en dos tramos con unión, o se compra postformado o en piedra por metro.`);
    notes.push(...counterNotes);

    let bridgeAt: number | undefined; // dónde van las notas de los puentes; sin altos no hay puentes
    if (opts.uppers !== false) {
      const high = freeWallRuns(world, room.id, { height: KITCHEN.upperHeight, elevation: KITCHEN.upperElevation, minLength: KITCHEN.minModule, swingDepth: UPPER_SWING }).filter((r) => r.wall === opts.wall);
      if (KITCHEN.upperElevation + KITCHEN.upperHeight > room.height) notes.push(`El cuarto mide ${room.height} mm de alto: no caben muebles altos a ${KITCHEN.upperElevation} mm.`);
      else {
        let n = 0;
        const stoveM = modules.find((m) => m.role === "stove");
        // Sin mueble: sobre la estufa va la campana, también cuando va sobre el mueble del horno, y los aparatos que llegan a menos de 30 cm de esa altura ocupan su hueco entero.
        const holes = [...(stoveM ? [[stoveM.offset, stoveM.offset + stoveM.params.width]] : []), ...(hob ? [[hob.offset, hob.offset + hob.width]] : []), ...slots.filter((s) => s.type === "range" || s.top > KITCHEN.upperElevation - 300).map((s) => [s.a, s.b])].sort((x, y) => x[0] - y[0]);
        // En la L: el muro principal lleva sus altos hasta la esquina, el último esquinero; el de giro los arranca a 400 de ella.
        let upLo = from, upHi = to, cornerUp: KitchenModule | undefined;
        if (arm?.role === "turn") {
          // Los 250 mm de más hacia la esquina, salvo que ahí el alto tape un punto del muro que arrancando donde los bajos no tapaba.
          // Con los bordes del aviso: un alto tapa lo que queda a menos de 40 mm de sus costados. Lo que tapa el de 400 y no el de 650 va de (z0, z1] a la izquierda y de [z0, z1) a la derecha.
          const [z0, z1] = arm.end === "left" ? [from - CORNER.start + CORNER.upStart - COVER, from - COVER] : [to + COVER, to + CORNER.start - CORNER.upStart + COVER];
          const inside = (x: number) => (arm.end === "left" ? x > z0 && x <= z1 : x >= z0 && x < z1);
          const top = KITCHEN.upperElevation + KITCHEN.upperHeight, hides = wallPoints.some((p) => p.height !== undefined && inside(p.offset) && p.height > KITCHEN.upperElevation - COVER_UP && p.height < top + COVER_UP);
          if (!hides) { if (arm.end === "left") upLo = from - CORNER.start + CORNER.upStart; else upHi = to + CORNER.start - CORNER.upStart; }
        }
        if (arm?.role === "main") {
          const c0 = arm.end === "right" ? to - CORNER.upper : from, c1 = c0 + CORNER.upper;
          if (high.some((r) => r.from <= c0 && r.to >= c1)) {
            cornerUp = { name: CORNER_UPPER, role: "upper", offset: c0, elevation: KITCHEN.upperElevation, params: { width: CORNER.upper, height: KITCHEN.upperHeight, depth: KITCHEN.upperDepth, doors: 1, ...(arm.end === "left" ? { hingeSide: "right" as const } : {}), blind: { side: arm.end, width: CORNER.upStart }, shelves: 1, joinery: "minifix" } };
            if (arm.end === "right") upHi = c0; else upLo = c1;
          } else notes.push(`${CORNER_UPPER}: sin poner. En la esquina, a la altura de los altos, estorba una ventana u otro mueble.`);
        }
        if (cornerUp && arm!.end === "left") modules.push(cornerUp);
        const pieces: [number, number][] = [];
        for (const r of high) {
          let a = Math.max(r.from, upLo);
          const b = Math.min(r.to, upHi);
          for (const [h0, h1] of holes) { if (!(a < h1 && h0 < b)) continue; pieces.push([a, h0]); a = h1; }
          pieces.push([a, b]);
        }
        const tallNear = (x: number, dir: -1 | 1) => proud.some((s) => s.top > KITCHEN.upperElevation && s.reach > UPPER_FRONT && near(s, x, dir));
        const byTower = (x: number, dir: -1 | 1) => slots.some((s) => s.type === "tower" && near(s, x, dir));
        const onlyCorner = (x: number, dir: -1 | 1) => !proud.some((s) => s.type !== "corner" && s.top > KITCHEN.upperElevation && s.reach > UPPER_FRONT && near(s, x, dir));
        for (const [a, b] of pieces) {
          if (b - a < KITCHEN.minModule) continue;
          const tl = tallNear(a, -1), tr = tallNear(b, 1);
          let x = a;
          splitBeside(b - a, tl, tr).forEach((w, i, all) => {
            const L = tl && i === 0, R = tr && i === all.length - 1, was = turned, doors = doorsFor(w, L, R, (L && onlyCorner(a, -1)) || (R && onlyCorner(b, 1)));
            // Junto a la torre la nota es otra: la torre no es un aparato.
            if (tower && (L || R) && doors.doors === 1 && (!L || byTower(a, -1)) && (!R || byTower(b, 1))) { towerTurn = true; turned = was; }
            modules.push({ name: `Alto ${++n}`, role: "upper", offset: x, elevation: KITCHEN.upperElevation, params: { width: w, height: KITCHEN.upperHeight, depth: KITCHEN.upperDepth, ...doors, shelves: 1, joinery: "minifix" } }); x += w;
          });
        }
        if (cornerUp && arm!.end === "right") modules.push(cornerUp);
        if (stoveM || hob || slots.some((s) => s.type === "range")) notes.push("Sobre la estufa dejé libre para la campana.");
        // Con la zona de cocción, si el muro estaba libre a esa altura, lo que no dejó altos fue el hueco de la campana, no una ventana.
        const open = hob && high.some((r) => Math.min(r.to, to) - Math.max(r.from, from) >= KITCHEN.minModule);
        if (!n && !cornerUp) notes.push(open ? "No quedó tramo para muebles altos: a los lados de la campana sobran menos de 300 mm." : "No quedó tramo libre para muebles altos: una ventana u otro mueble ocupa esa altura.");
        if (opts.bridge !== false) bridgeAt = notes.length;
      }
    }
    const turnAt = notes.length;
    if (turned) notes.push(towerTurn ? "Junto a un aparato que sobresale o a la torre, el mueble lleva una sola puerta que abre hacia el otro lado." : "Junto a un aparato que sobresale, el mueble lleva una sola puerta que abre hacia el otro lado.");
    else if (towerTurn) notes.push("Junto a la torre, el alto lleva una sola puerta que abre hacia el otro lado.");
    if (bare) notes.push("Entre dos aparatos que sobresalen, el mueble va abierto, sin puertas.");
    if (cornerTurn) notes.push("Junto al esquinero, el primer mueble lleva una sola puerta que abre hacia el otro lado: así no choca con él.");
    if (hob) {
      // Un punto de gas en el borde de la cocina, fuera de ella, no da módulo de estufa, pero el mueble de esa punta va abierto por él: la nota no dice que no hay.
      const edgeGas = wallPoints.find((p) => p.kind === "gas" && !onWall.includes(p) && !behind(p) && p.offset > from - COVER && p.offset < to + COVER && (p.height ?? 0) < KITCHEN.baseHeight + COVER_UP);
      notes.push(edgeGas ? cookEdgeNote(edgeGas.offset) : COOK_NOTE);
      if (wetNote) notes.push(wetNote);
    }
    if (ovenNote) notes.push("Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.");
    if (tower) {
      notes.push(`${TOWER_NAME}: al fondo de la caja del horno se le hace un recorte para el enchufe y la ventilación. La torre se fija al muro para que no se vuelque.`);
      // Sin gas la estufa va sobre un bajo de 600 o más. Si la fila no dejó ninguno, la nota no lo promete: dice cómo darle sitio.
      if (!gas) notes.push(modules.some((m) => (m.role === "base" || m.role === "drawers") && m.params.width >= KITCHEN.stoveWidth)
        ? `${TOWER_NAME}: no hay punto de gas, así que la estufa es eléctrica o de inducción. Va sobre cualquier bajo de 600 o más: la cocina no le marca sitio.`
        : `${TOWER_NAME}: no hay punto de gas, así que la estufa es eléctrica o de inducción. En esta cocina no queda un bajo de 600 o más para ella. Para darle sitio, deshaz y pide la cocina más larga, o "con horno", sin torre: la estufa va sobre el mueble del horno.`);
    }

    // Tomas, solo si se piden: las de los aparatos nuevos y las del mesón. No mueven ningún mueble. Sobre una estufa de piso o sobre la zona de cocción no van.
    const cooking = [...[...old, ...slots.filter((s) => s.kind === "new")].filter((s) => s.type === "range").map((s): [number, number] => [s.boxA, s.boxB]), ...(hob ? [[hob.offset, hob.offset + hob.width] as [number, number]] : [])];
    const wired = opts.outlets ? planOutlets(world, room, opts.wall, modules, appliances, cooking) : undefined;
    // La nota de no perforar solo va si la cocina trae altos que colgar.
    if (wired) notes.push(...(wired.points.length && modules.some((m) => m.role === "upper") ? [OUTLET_NOTE] : []), ...wired.said);

    // Conexiones que faltan, en una sola frase, contando las tomas del plan. La cocina no crea puntos de agua ni de gas.
    const wiredRoom = wired?.room ?? room;
    const lacking = appliances.map((a) => ({ name: a.name, needs: missingConnections(wiredRoom, a.type, boxAt(a.offset, a.elevation, a.params)) })).filter((l) => l.needs.length);
    if (lacking.length) notes.push(`Falta por conectar: ${lacking.map((l) => `${l.name} (${l.needs.map((k) => NEED_NAME[k]).join(", ")})`).join("; ")}.`);
    if (!wired && lacking.some((l) => l.needs.includes("outlet"))) notes.push(KITCHEN_OUTLET_HINT);

    // Puentes, al final: sobre la nevera nueva, a todo su hueco para empatar con el alto vecino, y sobre cada nevera que ya estaba dentro de la fila o pegada a una punta, a su ancho.
    // Solo las que llegan a menos de 30 cm de los altos, que son las que les dejan hueco. Entran entre los altos, en su sitio de izquierda a derecha, sin número.
    if (bridgeAt !== undefined) {
      const fridges = [...slots.filter((s) => s.kind === "new"), ...old.filter((s) => s.a <= to && s.b >= from)].filter((s) => s.type === "fridge" && s.top > KITCHEN.upperElevation - 300)
        .map((s): Bridged => ({ a: s.a, b: s.b, top: s.top, ...(s.kind === "old" ? { name: s.name } : { asked: want.get("fridge")?.height !== undefined }) }));
      const over = fridges.length ? planBridges(world, room, wiredRoom, opts.wall, fridges, modules, appliances) : undefined;
      if (over) {
        // Si el puente es el único alto, la nota de no perforar no salió: la lleva él.
        if (over.modules.length && wired?.points.length && !modules.some((m) => m.role === "upper")) over.said.push(`${BRIDGE}: al colgarlo, no perfores en la vertical de las tomas: por ahí sube la tubería.`);
        for (const m of over.modules) { const i = modules.findIndex((x) => x.role === "upper" && x.offset > m.offset); modules.splice(i < 0 ? modules.length : i, 0, m); }
        // El puente junto a la torre con una sola puerta: si ningún alto lo dijo ya, la nota de la torre lo dice.
        if (over.turned && !towerTurn) {
          if (turned) notes[turnAt] = "Junto a un aparato que sobresale o a la torre, el mueble lleva una sola puerta que abre hacia el otro lado.";
          else notes.splice(turnAt, 0, "Junto a la torre, el alto lleva una sola puerta que abre hacia el otro lado.");
        }
        notes.splice(bridgeAt, 0, ...over.said);
      }
    }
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

// ---------- Cocina en L ----------

/** El muro vecino de cada esquina, mirando el muro desde dentro: a la derecha el siguiente en el sentido del reloj, que la toca con su punta izquierda; a la izquierda el anterior, con su punta derecha. */
const NEXT: Record<WallSide, WallSide> = { north: "east", east: "south", south: "west", west: "north" };
const PREV: Record<WallSide, WallSide> = { north: "west", west: "south", south: "east", east: "north" };
const turnWallOf = (wall: WallSide, side: Side): WallSide => (side === "right" ? NEXT[wall] : PREV[wall]);
const cap1 = (x: string) => `${x.charAt(0).toUpperCase()}${x.slice(1)}`;

/**
 * Lo que ocupa los primeros `depth` mm de un muro desde su punta `end`, a la altura de los bajos: el más cercano a la esquina. Puertas, pasos, ventanas bajas, columnas y muebles;
 * y los puntos de agua o gas que el esquinero taparía: los de sus primeros `cover` mm.
 */
function inCorner(world: World, room: Room, wall: WallSide, end: Side, depth: number, cover = depth): string | undefined {
  const len = wallLength(room, wall), [z0, z1] = end === "right" ? [len - depth, len] : [0, depth], top = KITCHEN.baseHeight;
  const [c0, c1] = end === "right" ? [len - cover, len] : [0, cover];
  const away = (a: number, b: number) => (end === "right" ? len - b : a);
  const found: { d: number; what: string }[] = [];
  for (const o of effectiveOpenings(world, room, wall)) {
    if ((o.type === "window" && o.sill >= top) || !cross(o.offset, o.offset + o.width, z0, z1)) continue;
    found.push({ d: away(o.offset, o.offset + o.width), what: o.type === "window" ? "una ventana" : o.type === "door" ? "una puerta" : "un paso" });
  }
  for (const b of room.blocks ?? []) { const span = blockOnWall(room, b, wall); if (span && cross(span[0], span[1], z0, z1)) found.push({ d: away(span[0], span[1]), what: b.name }); }
  for (const i of world.items) {
    if (i.roomId !== room.id) continue;
    const box = itemBox(room, i), [a, b] = spanOnWall(room, wall, box);
    if (distanceToWall(room, wall, box) <= 50 && box.min[1] < top && cross(a, b, z0, z1)) found.push({ d: away(a, b), what: i.name });
  }
  // Un punto de agua o de gas tapado por el esquinero, o a menos de 40 mm de su borde, como lo cuentan los avisos. El de gas, a cualquier altura:
  // arriba lo taparía el alto esquinero, y la cocina en línea pone debajo de él el módulo de la estufa, sin alto encima.
  for (const p of room.points ?? []) {
    if (p.wall === wall && p.offset !== undefined && (p.kind === "drain" || p.kind === "water" || p.kind === "gas") && (p.kind === "gas" || (p.height ?? 0) < top + COVER_UP) && p.offset > c0 - COVER && p.offset < c1 + COVER) found.push({ d: away(p.offset, p.offset), what: p.name });
  }
  return found.sort((x, y) => x.d - y.d)[0]?.what;
}

/** Si una puerta que abre hacia la habitación barre los primeros `depth` mm de un muro desde su punta `end`, en la franja de la fila. */
function swingInCorner(world: World, room: Room, wall: WallSide, end: Side, depth: number): boolean {
  const len = wallLength(room, wall), [z0, z1] = end === "right" ? [len - depth, len] : [0, depth];
  return doorSweeps(world).some((s) => { if (s.into !== room.id) return false; const span = sweepOnWall(room, wall, s, ROW_SWING); return !!span && cross(span[0], span[1], z0, z1); });
}

/** Tramo libre de un muro desde su punta `end`, a la altura de los bajos. Con `wide`, pasa a través de los aparatos que ya estaban apoyados en él, como la cocina en línea. */
function fromCorner(world: World, room: Room, wall: WallSide, end: Side, wide = false): number {
  const len = wallLength(room, wall), through = wide ? throughOf(world, room, wall) : [];
  const view: World = through.length ? { ...world, items: world.items.filter((i) => !through.includes(i)) } : world;
  const run = freeWallRuns(view, room.id, { height: KITCHEN.baseHeight, elevation: 0, swingDepth: ROW_SWING }).find((r) => r.wall === wall && (end === "right" ? r.to === len : r.from === 0));
  return run?.length ?? 0;
}

/** Una copia del mundo con la cocina de `plan` ya puesta, para calcular el otro brazo contra ella. */
function withPlan(world: World, roomId: string, plan: KitchenPlan): World {
  const copy: World = { ...world, rooms: world.rooms.map((r) => (r.id === roomId ? { ...r, points: [...(r.points ?? [])] } : r)), items: [...world.items] };
  placePlan(copy, roomId, plan);
  return copy;
}

/** Pone en el mundo los muebles, los aparatos nuevos y las tomas de un plan, en ese orden. */
function placePlan(world: World, roomId: string, plan: KitchenPlan): { items: PlacedItem[]; points: ElectricPoint[] } {
  const items = [
    ...plan.modules.map((m) => placeCabinet(world, { roomId, wall: plan.wall, offset: m.offset, elevation: m.elevation, name: m.name, params: m.params })),
    ...plan.appliances.filter((a) => !a.existingId).map((a) => placeCabinet(world, { roomId, wall: plan.wall, offset: a.offset, elevation: a.elevation, name: a.name, params: a.params, appliance: { type: a.type } })),
  ];
  const points = plan.points.map((p) => addPoint(world, roomId, { kind: "outlet", name: p.name, wall: plan.wall, offset: p.offset, height: p.height, gfci: true }));
  return { items, points };
}

/**
 * Cocina en L: un brazo en el muro seleccionado, hasta la esquina, con el esquinero; y otro en el muro vecino, desde 650 mm de la esquina.
 * Cada brazo sale con las reglas de la cocina en línea sobre su tramo. Cada aparato va al primer brazo donde cabe: el principal y luego el de giro.
 * El horno sin torre y la estufa de piso prueban primero el brazo que tiene el punto de gas, y la torre va al brazo de la nevera.
 */
function planCorner(world: World, opts: KitchenOptions): KitchenPlan {
  const room = getRoom(world, opts.roomId), wall = opts.wall, len = wallLength(room, wall), ask = opts.corner!;
  const asked = [...wantedOf(opts).values()];
  const L = (w: WallSide) => WALL_NAMES[w];
  const inLine = 'Puedes pedir la cocina en línea: escribe "cocina".';
  /** Los dos brazos hacia ese lado: el principal hasta la esquina y el de giro desde 650 de ella, con sus largos. Lanza un error si los largos pedidos no sirven. */
  const armsOf = (side: Side) => {
    const turnWall = turnWallOf(wall, side), turnEnd = other(side), turnLen = wallLength(room, turnWall), notes: string[] = [];
    if (opts.length !== undefined && opts.length < CORNER.base) throw new Error(`La cocina en L pide al menos ${CORNER.base} mm en el ${L(wall)}: lo que mide el esquinero. Pediste ${opts.length}.`);
    if (ask.length !== undefined && ask.length < CORNER.start + KITCHEN.minModule) throw new Error(`La cocina en L pide al menos ${CORNER.start + KITCHEN.minModule} mm en el ${L(turnWall)}: ${CORNER.start} desde la esquina y un módulo de ${KITCHEN.minModule}. Pediste ${ask.length}.`);
    const mainFree = fromCorner(world, room, wall, side, true), turnFree = fromCorner(world, room, turnWall, turnEnd, true);
    let mainLen: number;
    if (opts.from !== undefined) {
      // El arranque pedido es la punta libre del brazo principal: con la esquina a la derecha, desde ahí hasta ella.
      if (side === "left") throw new Error('Con la esquina a la izquierda, la cocina arranca en ella: di su largo, por ejemplo "cocina en L de 3 m y 2 m".');
      if (opts.length !== undefined) throw new Error("En la cocina en L el brazo de este muro llega hasta la esquina: di su largo o desde dónde arranca, no los dos.");
      if (opts.from < len - mainFree) throw new Error(`En el ${L(wall)} de ${room.name} no hay un tramo libre desde ${opts.from} mm hasta la esquina. Mueve lo que estorba o pide la cocina más corta.`);
      if (len - opts.from < CORNER.base) throw new Error(`La cocina en L pide al menos ${CORNER.base} mm en el ${L(wall)}: lo que mide el esquinero. Desde ${opts.from} mm quedan ${len - opts.from}.`);
      mainLen = len - opts.from;
    } else mainLen = Math.min(opts.length ?? Math.min(mainFree, 4000), mainFree);
    const turnTotal = Math.min(ask.length ?? Math.min(turnFree, 4000), turnFree);
    if (opts.length && opts.length > mainLen) notes.push(`Pediste ${opts.length} mm en el ${L(wall)} y el tramo libre desde la esquina da ${mainLen}: ese brazo quedó de ${mainLen} mm.`);
    if (ask.length && ask.length > turnTotal) notes.push(`Pediste ${ask.length} mm en el ${L(turnWall)} y el tramo libre desde la esquina da ${turnTotal}: ese brazo quedó de ${turnTotal} mm.`);
    const mainArm: Arm = { role: "main", end: side, from: side === "right" ? len - mainLen : 0, to: side === "right" ? len : mainLen };
    const turnArm: Arm = { role: "turn", end: turnEnd, from: turnEnd === "left" ? CORNER.start : turnLen - turnTotal, to: turnEnd === "left" ? turnTotal : turnLen - CORNER.start };
    // El tramo de cada brazo contando la esquina: el de la cocina en línea con la que se compara.
    const turnLine: [number, number] = turnEnd === "left" ? [0, turnTotal] : [turnLen - turnTotal, turnLen];
    return { turnWall, turnEnd, turnLen, notes, mainArm, turnArm, turnLine };
  };
  /**
   * El punto de agua o de gas cuyo módulo (el del lavaplatos o el de la estufa) la cocina en línea pone sobre ese tramo y el brazo no, porque la esquina le quita el sitio.
   * Se compara sin aparatos ni altos: esos módulos salen de los puntos y del tramo libre.
   */
  const lost = (w: WallSide, arm: Arm, line: [number, number]): string | undefined => {
    const bare: KitchenOptions = { roomId: room.id, wall: w, uppers: false, appliances: [], outlets: false, bridge: false };
    let inArm: KitchenPlan, inRow: KitchenPlan;
    try { inArm = planRow(world, bare, { ...arm }); inRow = planRow(world, { ...bare, from: line[0], length: line[1] - line[0] }); } catch { return undefined; }
    for (const role of ["sink", "stove"] as const) {
      const m = inRow.modules.find((x) => x.role === role);
      if (!m || inArm.modules.some((x) => x.role === role)) continue;
      const kinds = role === "sink" ? ["drain", "water"] : ["gas"];
      const p = (room.points ?? []).filter((q) => q.wall === w && q.offset !== undefined && kinds.includes(q.kind) && q.offset >= m.offset && q.offset <= m.offset + m.params.width).sort((x, y) => kinds.indexOf(x.kind) - kinds.indexOf(y.kind))[0];
      if (!p) continue;
      return `la esquina no deja sitio al módulo ${role === "sink" ? "del lavaplatos" : "de la estufa"} sobre ${p.kind === "gas" ? "el punto de gas" : p.kind === "drain" ? "el desagüe" : "el punto de agua"} de ${p.offset} mm, en el ${L(w)}`;
    }
    return undefined;
  };
  /** Por qué no se arma la L en esa esquina, o nada si se puede. */
  const why = (side: Side): string | undefined => {
    const turn = turnWallOf(wall, side), end = other(side);
    const there = `No se puede armar la cocina en L: en la esquina del ${L(wall)} con el ${L(turn)}`;
    const a = inCorner(world, room, wall, side, CORNER.base);
    if (a) return `${there} estorba ${a}, en el ${L(wall)}. ${inLine}`;
    const b = inCorner(world, room, turn, end, CORNER.start, FRONT);
    if (b) return `${there} estorba ${b}, en el ${L(turn)}. ${inLine}`;
    if (swingInCorner(world, room, wall, side, CORNER.base) || swingInCorner(world, room, turn, end, CORNER.start)) return `${there}, el esquinero quedaría donde abre una puerta. ${inLine}`;
    const free = fromCorner(world, room, turn, end);
    if (free < CORNER.start + KITCHEN.minModule) return `No se puede armar la cocina en L hacia la ${SIDE[side]}: el ${L(turn)} no da ni para un módulo de ${KITCHEN.minModule} mm después de los ${CORNER.start} de la esquina. Desde ella hay ${free} mm libres. ${inLine}`;
    // Los largos que no sirven se dicen después, con la esquina ya escogida.
    let arms: ReturnType<typeof armsOf>;
    try { arms = armsOf(side); } catch { return undefined; }
    const c = lost(wall, arms.mainArm, [arms.mainArm.from, arms.mainArm.to]) ?? lost(turn, arms.turnArm, arms.turnLine);
    if (c) return `No se puede armar la cocina en L hacia la ${SIDE[side]}: ${c}. ${inLine}`;
    return undefined;
  };
  // La esquina: la pedida, o la del muro de giro con más tramo libre desde ella; en empate, la derecha. Entre las que sirven, si alguna sirve.
  const options = (["right", "left"] as Side[]).map((side) => ({ side, bad: why(side), free: fromCorner(world, room, turnWallOf(wall, side), other(side)) }));
  const best = (xs: typeof options) => xs.slice().sort((x, y) => y.free - x.free)[0];
  // Con el arranque pedido, la esquina es la de la derecha: la cocina va desde él hasta ella.
  const choice = ask.side ? options.find((o) => o.side === ask.side)! : opts.from !== undefined ? options.find((o) => o.side === "right")! : best(options.filter((o) => !o.bad)) ?? best(options);
  if (choice.bad) throw new Error(choice.bad);
  const side = choice.side, { turnWall, turnEnd, turnLen, notes, mainArm, turnArm } = armsOf(side);

  // A qué brazo va cada aparato. Lo que ya está en el muro de giro y no en el principal se queda allá; el horno y la estufa de piso, al brazo del gas.
  type Which = "main" | "turn";
  const gasIn = (w: WallSide, a: Arm) => (room.points ?? []).some((p) => p.wall === w && p.kind === "gas" && p.offset !== undefined && p.offset > a.from && p.offset < a.to);
  const onWall = (w: WallSide, type: string) => throughOf(world, room, w).some((i) => i.appliance?.type === type);
  const range = asked.some((a) => a.type === "range");
  const assign = new Map<KitchenApplianceType, Which>(), tried = new Map<KitchenApplianceType, Set<Which>>(), firstWhy = new Map<KitchenApplianceType, string>();
  const put = (type: KitchenApplianceType, at: Which) => { assign.set(type, at); (tried.get(type) ?? tried.set(type, new Set()).get(type)!).add(at); };
  for (const a of asked) {
    const cook = a.type === "range" || (a.type === "oven" && !a.tower);
    put(a.type, !onWall(wall, a.type) && onWall(turnWall, a.type) ? "turn" : cook && !gasIn(wall, mainArm) && gasIn(turnWall, turnArm) ? "turn" : "main");
  }
  // Con estufa de piso el horno sobra, en el brazo que sea: va con ella para que lo diga. La torre va junto a la nevera.
  const follow = (type: KitchenApplianceType, lead: KitchenApplianceType) => { if (assign.has(type) && assign.has(lead) && assign.get(type) !== assign.get(lead)) put(type, assign.get(lead)!); };
  const towered = asked.some((a) => a.type === "oven" && a.tower);
  if (range) follow("oven", "range"); else if (towered) follow("oven", "fridge");
  const FINAL = /ya está en este muro|ya trae horno/;
  let main!: KitchenPlan, turn!: KitchenPlan;
  for (let round = 0; round < 8; round++) {
    const pick = (at: Which) => asked.filter((a) => assign.get(a.type) === at);
    main = planRow(world, { ...opts, from: undefined, length: undefined, corner: undefined, appliances: pick("main") }, mainArm);
    // El brazo de giro se calcula con el principal ya puesto: ve su esquinero, sus altos y sus tomas.
    const esq = main.modules.find((m) => m.name === CORNER_BASE)!;
    const carrier = main.modules.find((m) => m.params.countertop && m.offset <= esq.offset && m.offset + m.params.countertop.span! >= esq.offset + esq.params.width);
    turnArm.edge = carrier ? frontDepth(carrier.params) + (carrier.params.countertop!.overhang ?? 20) : undefined;
    turnArm.upper = main.modules.some((m) => m.role === "upper" && (side === "right" ? m.offset + m.params.width === len : m.offset === 0));
    turn = planRow(withPlan(world, room.id, main), { ...opts, wall: turnWall, from: undefined, length: undefined, corner: undefined, appliances: pick("turn") }, turnArm);
    let moved = false;
    for (const a of asked) {
      const at = assign.get(a.type)!, skip = (at === "main" ? main : turn).skipped.find((x) => x.type === a.type), next: Which = at === "main" ? "turn" : "main";
      if (!skip || FINAL.test(skip.reason) || tried.get(a.type)!.has(next) || (a.type === "oven" && range)) continue;
      if (!firstWhy.has(a.type)) firstWhy.set(a.type, skip.reason);
      put(a.type, next); moved = true;
    }
    if (range) follow("oven", "range");
    // La torre va al brazo donde quedó la nevera, si allí no se ha probado.
    const fridgeAt = assign.get("fridge"), fridgeIn = fridgeAt && !(fridgeAt === "main" ? main : turn).skipped.some((x) => x.type === "fridge");
    if (towered && !range && fridgeIn && assign.get("oven") !== fridgeAt && !tried.get("oven")!.has(fridgeAt)) { put("oven", fridgeAt); moved = true; }
    if (!moved) break;
  }

  // Lo que no cupo en ningún brazo se dice una vez, con el motivo del primero que se probó y en ese brazo.
  for (const [type, was] of firstWhy) {
    const at = assign.get(type)!, last = at === "main" ? main : turn, first = at === "main" ? turn : main, x = last.skipped.find((k) => k.type === type);
    if (!x) continue;
    last.skipped = last.skipped.filter((k) => k !== x);
    last.notes = last.notes.filter((n) => n !== x.reason);
    first.skipped.push({ type, reason: was });
    first.notes.unshift(was);
  }
  // Notas de un brazo que el otro desmiente: la falta de lavaplatos si el otro lo tiene, y la estufa eléctrica de la torre si el otro tiene la del gas.
  const has = (plan: KitchenPlan, role: KitchenModule["role"]) => plan.modules.some((m) => m.role === role);
  if (has(turn, "sink")) main.notes = main.notes.filter((n) => n !== NO_DRAIN);
  else turn.notes = turn.notes.filter((n) => n !== NO_DRAIN); // si a los dos les falta, lo dice el principal
  for (const [a, b] of [[main, turn], [turn, main]]) if (has(b, "stove") || b.appliances.some((x) => x.type === "range")) a.notes = a.notes.filter((n) => !n.startsWith(`${TOWER_NAME}: no hay punto de gas`));

  // Lo que queda entre el esquinero y el primer mueble del brazo de giro: los 50 de holgura, y lo que sobre si ahí no cupo un módulo. Todo va con una regleta.
  const near = (x: { offset: number; params: { width: number } }) => (turnEnd === "left" ? x.offset : turnLen - x.offset - x.params.width);
  const floor = [...turn.modules.filter((m) => m.elevation === 0), ...turn.appliances.filter((a) => a.elevation < KITCHEN.baseHeight)];
  const first = Math.min(...floor.map(near));
  if (first > CORNER.start) {
    const at = turnEnd === "left" ? CORNER.start : turnLen - first;
    turn.notes = turn.notes.filter((n) => n !== `Queda un remate de ${first - CORNER.start} mm a ${at} mm de la izquierda: se tapa con una regleta del mismo tablero.`);
  }
  const corner = [
    ...notes,
    `${CORNER_BASE}: llega hasta la esquina y queda ciego del lado del ${L(turnWall)}. Su puerta abre hacia el cuarto.`,
    `Entre el esquinero y el primer mueble del ${L(turnWall)} quedan ${first - KITCHEN.baseDepth} mm: se tapan con una regleta del mismo tablero.`,
  ];
  // El mesón del brazo de giro llega hasta el canto del otro solo si arranca en la esquina con un mueble debajo.
  const joined = turn.modules.some((m) => m.params.countertop && (turnEnd === "left" ? (m.params.countertop.lead ?? 0) > 0 : m.offset + m.params.countertop.span! === turnLen - turnArm.edge!));
  // Por metro, cada muro ya dice en cuántas piezas va su mesón: la nota solo dice cómo se unen en la esquina. En piedra, la unión la hace el instalador.
  const cmat = materialOf(opts);
  if (joined) corner.push(cmat === "melamine"
    ? "Mesón: va en dos piezas, una por muro, unidas a tope en la esquina con herraje de unión de mesón por debajo. Si lo haces en piedra, el corte a 45° lo hace quien lo corte."
    : COUNTERTOPS[cmat].stone ? "Mesón: el de cada muro se une a tope con el del otro en la esquina. Esa unión la hace el instalador de la tienda."
      : "Mesón: el de cada muro se une a tope con el del otro en la esquina, con herraje de unión de mesón por debajo.");

  // Los módulos se numeran de izquierda a derecha en toda la L.
  const [left, right] = side === "right" ? [main, turn] : [turn, main];
  for (const kind of ["Bajo", "Alto"]) {
    const re = new RegExp(`^${kind} (\\d+)$`), count = left.modules.filter((m) => re.test(m.name)).length;
    for (const m of right.modules) { const k = m.name.match(re); if (k) m.name = `${kind} ${Number(k[1]) + count}`; }
  }
  return { ...main, turn, corner: { side, wall: turnWall, notes: corner } };
}

// ---------- Isla ----------

/**
 * Isla de guardado: bajos de cocina en fila (900 con el mesón y 600 de fondo), sueltos en el cuarto, con un mesón propio que vuela 20 mm por el frente y la cubre de punta a punta.
 * Ancho de 900 a 3000; por defecto, el de la fila de bajos sin nevera ni torre, hasta 2400, en módulos iguales de medidas redondas. Pasillo de 1000 entre los frentes
 * de los dos mesones, que si no cabe baja hasta 900; detrás y en cada punta, 900 o más de paso. En las puntas, el paso cubre también los 600 del pasillo más cerca de la isla,
 * donde barren sus puertas y sus cajones. Una puerta del cuarto deja libres frente a ella 900 mm, o su ancho si es mayor.
 */
export const ISLAND = { minWidth: 900, maxWidth: 3000, defaultMax: 2400, aisle: 1000, minAisle: 900, maxAisle: 1500, passage: 900, door: 900, swing: 600 } as const;
/** Fondo de la isla con su mesón: 600 del mueble, 18 de puerta y 20 de vuelo. */
const ISLAND_DEPTH = FRONT + 20;
const ISLAND_NAME = "Isla";
const ISLAND_BACK_NOTE = "Isla: su espalda queda a la vista y la cierra el fondo de cada mueble. Si la quieres más bonita, enchápala o píntala.";

interface IslandAsk { width?: number; aisle: number; asked: boolean }
/** La isla pedida, validada antes de mirar el cuarto. */
function islandAsk(opts: KitchenOptions): IslandAsk | undefined {
  if (!opts.island) return undefined;
  const o = opts.island === true ? {} : opts.island;
  if (o.width !== undefined && !(o.width >= ISLAND.minWidth && o.width <= ISLAND.maxWidth)) throw new Error(`Isla: el ancho va de ${ISLAND.minWidth} a ${ISLAND.maxWidth} mm; pediste ${o.width}.`);
  if (o.aisle !== undefined && !(o.aisle >= ISLAND.minAisle && o.aisle <= ISLAND.maxAisle)) throw new Error(`Isla: el pasillo va de ${ISLAND.minAisle} a ${ISLAND.maxAisle} mm; pediste ${o.aisle}.`);
  return { ...(o.width !== undefined ? { width: Math.round(o.width) } : {}), aisle: Math.round(o.aisle ?? ISLAND.aisle), asked: o.aisle !== undefined };
}

/** Lo que ocupa el cuarto visto desde el muro de la cocina: a lo largo de él (`u0`-`u1`, desde su izquierda) y hacia el cuarto (`v0`-`v1`, desde él). */
interface Rect { u0: number; u1: number; v0: number; v1: number; what: string }
function rectOf(room: Room, wall: WallSide, box: AABB, what: string): Rect {
  const [u0, u1] = spanOnWall(room, wall, box);
  return { u0, u1, v0: distanceToWall(room, wall, box), v1: roomSpan(room, wall) - distanceToWall(room, OPPOSITE[wall], box), what };
}
/** Caja de un mueble con su mesón, que puede salir más que él: vuela por el frente y en la L llega hasta el canto del otro muro. */
function boxWithCounter(room: Room, item: PlacedItem): AABB {
  const box = itemBox(room, item), c = item.params.countertop;
  if (!c) return box;
  const p = item.params, top = localToWorld({ min: [-(c.lead ?? 0), 0, 0], max: [Math.max(p.width, c.span ?? p.width), p.height, frontDepth(p) + (c.overhang ?? 20)] }, itemTransform(room, item));
  return { min: [0, 1, 2].map((k) => Math.min(box.min[k], top.min[k])) as AABB["min"], max: [0, 1, 2].map((k) => Math.max(box.max[k], top.max[k])) as AABB["max"] };
}

/** El mundo con la cocina del plan ya puesta, sus dos brazos si es en L. */
function kitchenWorld(world: World, roomId: string, plan: KitchenPlan): World {
  const copy: World = { ...world, rooms: world.rooms.map((r) => (r.id === roomId ? { ...r, points: [...(r.points ?? [])] } : r)), items: [...world.items] };
  placePlan(copy, roomId, plan);
  if (plan.turn) placePlan(copy, roomId, plan.turn);
  return copy;
}

/** Ancho redondo: módulos iguales de no más de 800, de un ancho múltiplo de 10. */
const roundIsland = (w: number) => { const n = Math.ceil(w / KITCHEN.maxModule); return n * Math.floor(w / n / 10) * 10; };

/** Por qué una isla no cabe, o dónde queda: su arranque en el muro de la cocina, el frente de la fila delante de ella, el pasillo y el paso detrás. */
type IslandSpot = { x: number; front: number; aisle: number; passage: number; what?: undefined };
type IslandFit = IslandSpot | { x?: undefined; what?: string };

/**
 * La isla frente a la fila del muro de la cocina, con la cocina ya calculada: no la mueve. Se busca el ancho mayor que quepa y, con él, el sitio más cercano al centro
 * del tramo de bajos, sin salirse del frente de la fila; con su pasillo, su paso detrás y en las puntas, y lejos de las puertas. Se ensaya en una copia del mundo con
 * la cocina puesta: si nacería con un aviso nuevo, no se pone. Si no cabe, la cocina sale igual y `skipped` dice por qué.
 */
function planIsland(world: World, opts: KitchenOptions, plan: KitchenPlan, ask: IslandAsk): KitchenPlan {
  const room = getRoom(world, opts.roomId), wall = plan.wall, back = OPPOSITE[wall], len = wallLength(room, wall), span = roomSpan(room, wall), P = ISLAND.passage;
  const skip = (reason: string): KitchenPlan => ({ ...plan, skipped: [...plan.skipped, { type: "island", reason: `Isla: sin colocar. ${reason}` }] });
  const need = KITCHEN.baseDepth + BOARD + 20 + ISLAND.minAisle + ISLAND_DEPTH + P;
  if (span < need) return skip(`Desde el ${WALL_NAMES[wall]}, la cocina, un pasillo de ${ISLAND.minAisle}, la isla y un paso de ${P} detrás piden ${need} mm. El cuarto mide ${span}.`);
  let kw: World;
  try { kw = kitchenWorld(world, room.id, plan); } catch { return skip("La cocina no se pudo ensayar con ella."); }

  // Lo que estorba: muebles y aparatos (la cocina también), con su mesón, y columnas. Y frente a cada puerta y cada paso del cuarto, 900 libres o el ancho de la hoja.
  const solid: Rect[] = [
    ...kw.items.filter((i) => i.roomId === room.id).map((i) => rectOf(room, wall, boxWithCounter(room, i), i.name)),
    ...(room.blocks ?? []).map((b) => rectOf(room, wall, blockBox(room, b), b.name)),
  ];
  const doors: Rect[] = (["north", "east", "south", "west"] as WallSide[]).flatMap((w) => effectiveOpenings(world, room, w).filter((o) => o.type !== "window").map((o) => {
    const deep = o.type === "door" ? Math.max(ISLAND.door, o.width) : ISLAND.door;
    return rectOf(room, wall, localToWorld({ min: [0, 0, 0], max: [o.width, 1, deep] }, itemTransform(room, { wall: w, offset: o.offset, elevation: 0 })), `${o.type === "door" ? "la puerta" : "el paso"} del ${WALL_NAMES[w]}`);
  }));
  // Lo que barren al abrir las puertas y los cajones de los muebles que no son de la fila: la isla no se pone ahí. Una puerta abierta pasa un poco de su bisagra.
  const swings: Rect[] = kw.items.filter((i) => i.roomId === room.id && i.kind === "cabinet" && ((i.params.doors ?? 0) > 0 || (i.params.drawers ?? 0) > 0)).map((i) => {
    const p = i.params, fd = frontDepth(p), leaf = (p.doors ?? 0) > 0 ? p.width / Math.max(1, p.doors ?? 1) : 0, reach = Math.max(leaf, (p.drawers ?? 0) > 0 ? p.depth : 0), past = 0.35 * leaf;
    return rectOf(room, wall, localToWorld({ min: [-past, 0, fd], max: [p.width + past, p.height, fd + reach] }, itemTransform(room, i)), i.name);
  });
  const cross2 = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;
  /** La isla de ancho `W` arrancando en `x`, medido en el muro de la cocina. */
  const fit = (x: number, W: number): IslandFit => {
    const x1 = x + W, inSpan = solid.filter((r) => cross2(r.u0, r.u1, x, x1));
    // El frente de la fila delante de la isla: lo más hondo de lo que está contra el muro. Todo lo demás que quede delante de ella le pone un límite a su espalda y su paso.
    const front = Math.max(0, ...inSpan.filter((r) => r.v0 <= 50).map((r) => r.v1));
    let limit = span, by = `el ${WALL_NAMES[back]}`;
    for (const r of inSpan) if (r.v0 > 50 && r.v0 < limit) { limit = r.v0; by = r.what; }
    const aisle = Math.min(ask.aisle, Math.floor((limit - P - ISLAND_DEPTH - front) / 10) * 10);
    if (aisle < ISLAND.minAisle) return { what: by };
    const c0 = front + aisle, c1 = c0 + ISLAND_DEPTH;
    const side = solid.find((r) => cross2(r.v0, r.v1, c0 - ISLAND.swing, c1) && (cross2(r.u0, r.u1, x - P, x) || cross2(r.u0, r.u1, x1, x1 + P)));
    if (side) return { what: side.what };
    const door = [...doors, ...swings].find((r) => cross2(r.u0, r.u1, x, x1) && cross2(r.v0, r.v1, c0, c1));
    if (door) return { what: door.what };
    return { x, front, aisle, passage: limit - c1 };
  };

  // Tramo de bajos de la fila, sin nevera ni torre: el centro de la isla y su ancho por defecto.
  const low = [...plan.modules.filter((m) => m.elevation === 0 && m.role !== "tower").map((m) => [m.offset, m.offset + m.params.width]), ...plan.appliances.filter((a) => a.elevation + a.params.height <= KITCHEN.baseHeight).map((a) => [a.offset, a.offset + a.params.width])];
  const from = plan.from, to = plan.from + plan.length;
  if (!low.length) low.push([from, to]);
  const t0 = Math.min(...low.map((x) => x[0])), t1 = Math.max(...low.map((x) => x[1])), mid = (t0 + t1) / 2;
  /** El sitio más cercano al centro para el ancho `W`, o por qué no cabe en el centro. Sin salirse del frente de la fila, de `a` a `b`. */
  const place = (W: number, a = from, b = to): IslandFit => {
    const lo = Math.max(a, P), hi = Math.min(b, len - P) - W;
    if (hi < lo) return {};
    const c = Math.min(Math.max(Math.round(mid - W / 2), lo), hi), xs = new Set([c, lo, hi]);
    for (const r of [...solid, ...doors, ...swings]) for (const x of [r.u1 + P, r.u0 - P - W, r.u1, r.u0 - W]) if (x >= lo && x <= hi) xs.add(Math.round(x));
    const first = fit(c, W);
    if (first.x !== undefined) return first;
    for (const x of [...xs].sort((a, b) => Math.abs(a - c) - Math.abs(b - c) || a - b)) { const f = fit(x, W); if (f.x !== undefined) return f; }
    return first;
  };

  // Anchos de mayor a menor: el pedido tal cual, o el de la fila redondeado; y luego más angosta, siempre redonda.
  const top = ask.width ?? Math.max(ISLAND.minWidth, roundIsland(Math.min(ISLAND.defaultMax, t1 - t0)));
  const widths = [...new Set([top, ...Array.from({ length: Math.floor((top - ISLAND.minWidth) / 10) }, (_, k) => roundIsland(top - 10 * (k + 1)))])].filter((w) => w <= top && w >= ISLAND.minWidth).sort((a, b) => b - a);
  let W = 0, got: IslandSpot | undefined;
  for (const w of widths) { const f = place(w); if (f.x !== undefined) { W = w; got = f; break; } }
  if (!got) {
    // Lo más ancho que cabría, para decir cuánto hay.
    let most = 0;
    for (let w = ISLAND.minWidth - 10; w > 0 && !most; w -= 10) if (place(w).x !== undefined) most = w;
    const room0 = Math.min(to, len - P) - Math.max(from, P);
    const what = room0 < ISLAND.minWidth ? undefined : place(ISLAND.minWidth).what;
    const there = most ? `caben ${most}` : "no cabe";
    return skip(what === undefined
      ? `Pide ${ISLAND.minWidth} mm de ancho, con ${P} de paso en cada punta, y frente a la cocina ${there}.`
      : `${what === `el ${WALL_NAMES[back]}` ? `Frente a la cocina no alcanza el fondo hasta el ${WALL_NAMES[back]}` : `Frente a la cocina estorba ${what}`}. Pide ${ISLAND.minWidth} mm de ancho con ${P} de paso alrededor, y ${there}.`);
  }

  // Muebles: los de la fila, en módulos iguales. La cajonera, frente a la estufa si la hay; si no, en medio. El mesón lo lleva el de la derecha, que es el primero visto desde el pasillo.
  const widthsOf = split(W);
  const cook = plan.modules.find((m) => m.role === "stove") ?? plan.appliances.find((a) => a.type === "range") ?? plan.modules.find((m) => m.role === "oven");
  const at = widthsOf.map((_, k) => got!.x + widthsOf.slice(0, k).reduce((a, b) => a + b, 0));
  const centerOf = (k: number) => at[k] + widthsOf[k] / 2;
  const drawerAt = cook ? widthsOf.map((_, k) => k).sort((a, b) => Math.abs(centerOf(a) - (cook.offset + cook.params.width / 2)) - Math.abs(centerOf(b) - (cook.offset + cook.params.width / 2)) || a - b)[0] : Math.floor((widthsOf.length - 1) / 2);
  const base = { height: KITCHEN.baseHeight, depth: KITCHEN.baseDepth, joinery: "minifix" as const, plinthHeight: PLINTH };
  const mat = materialOf(opts), cp = counterParams(mat);
  let n = 0;
  const modules: KitchenModule[] = widthsOf.map((w, k) => {
    const params: CabinetParams = k === drawerAt ? { ...base, width: w, drawers: 3, drawerHeight: 240 } : { ...base, width: w, doors: w <= 500 ? 1 : 2, shelves: 1 };
    return { name: k === drawerAt ? `${ISLAND_NAME} · cajonera` : widthsOf.length > 1 ? `${ISLAND_NAME} ${++n}` : ISLAND_NAME, role: "island", offset: len - at[k] - w, elevation: 0, params: { ...params, ...(k === widthsOf.length - 1 ? { countertop: { span: W, ...cp.top } } : { underCountertop: cp.under }) } };
  });
  const gap = span - got.front - got.aisle - ISLAND_DEPTH;

  // Ensayo: la isla no puede nacer con un aviso que la cocina sola no tenga.
  const known = checkWorld(kw).map((i) => i.message);
  let why: string | undefined;
  try {
    for (const m of modules) placeCabinet(kw, { roomId: room.id, wall: back, offset: m.offset, gap, elevation: 0, name: m.name, params: m.params });
    const born = checkWorld(kw).filter((i) => { const k = known.indexOf(i.message); if (k >= 0) known.splice(k, 1); return k < 0; });
    const bad = Object.keys(BRIDGE_WHY).map((code) => born.find((i) => i.code === code)).find((i) => i) ?? born[0];
    if (bad) why = bad.code === "front-clearance" ? `${bad.message.match(/^Frente a (.+?) quedan/)?.[1] ?? "un aparato"} quedaría sin espacio al frente` : BRIDGE_WHY[bad.code]?.(bad) ?? "no cabe bien";
  } catch { why = "no se puede armar un mueble de esas medidas"; }
  if (why) return skip(`Donde cabe, ${why}.`);

  const notes: string[] = [];
  // Si el ancho pedido cabría saliéndose del frente de la fila, lo que la angostó es la fila, no el paso en las puntas.
  if (ask.width !== undefined && W < ask.width) {
    const why = place(ask.width, 0, len).x === undefined ? `Con ${P} de paso en cada punta, quedó de ${W}.`
      : W + 10 > to - from ? `No se sale del frente de la cocina, que mide ${to - from}: quedó de ${W}.`
      : `No se sale del frente de la cocina, de ${from} a ${to} mm, y deja ${P} de paso en cada punta: quedó de ${W}.`;
    notes.push(`Isla: pediste ${ask.width} mm de ancho. ${why}`);
  }
  if (got.aisle < ask.aisle) notes.push(ask.asked ? `Isla: pediste un pasillo de ${ask.aisle} mm y caben ${got.aisle}.` : `Isla: el pasillo quedó de ${got.aisle} mm. Para ${ask.aisle} no queda espacio detrás.`);
  if (mat === "melamine" && W > 2440) notes.push(`Isla: su mesón mide ${W} mm y no sale de un tablero de 2,44 m: se hace en dos tramos con unión, o se compra postformado o en piedra por metro.`);
  notes.push(ISLAND_BACK_NOTE);
  return { ...plan, island: { wall: back, gap, from: got.x, width: W, aisle: got.aisle, passage: got.passage, modules, notes } };
}

/** La isla dicha corta: dónde queda, sus muebles, el pasillo y el paso, y sus notas. O por qué no se puso. */
function describeIsland(plan: KitchenPlan): string[] {
  const i = plan.island;
  if (!i) return plan.skipped.filter((s) => s.type === "island").map((s) => s.reason);
  return [
    `Isla de ${i.width} mm frente al ${WALL_NAMES[plan.wall]}, de ${i.from} a ${i.from + i.width} mm, mirando a la cocina: ${i.modules.map((m) => `${m.name} ${m.params.width}`).join(" · ")}.`,
    `Pasillo de ${i.aisle} mm entre los mesones y paso de ${i.passage} mm detrás.`,
    ...i.notes,
  ];
}

/** Coloca la cocina en el mundo: primero los muebles, luego los aparatos nuevos y al final las tomas del plan; en la L, un brazo y luego el otro; y al final la isla. Si algo no se puede colocar, no queda nada. */
export function buildKitchen(world: World, opts: KitchenOptions): { plan: KitchenPlan; items: PlacedItem[]; points: ElectricPoint[] } {
  const plan = planKitchen(world, opts);
  const room = getRoom(world, opts.roomId);
  const before = world.items.length, pointsBefore = room.points;
  try {
    const one = placePlan(world, opts.roomId, plan), two = plan.turn ? placePlan(world, opts.roomId, plan.turn) : { items: [], points: [] };
    const island = plan.island ? plan.island.modules.map((m) => placeCabinet(world, { roomId: opts.roomId, wall: plan.island!.wall, offset: m.offset, gap: plan.island!.gap, elevation: 0, name: m.name, params: m.params })) : [];
    return { plan, items: [...one.items, ...two.items, ...island], points: [...one.points, ...two.points] };
  } catch (e) {
    world.items.length = before;
    // `addPoint` cambia la lista por una nueva: devolver la de antes deja los puntos como estaban, también si no había lista.
    if (pointsBefore) room.points = pointsBefore; else delete room.points;
    throw e;
  }
}

/** La cocina dicha en una frase por módulo. Con aparatos, la fila se dice de izquierda a derecha. En la L, una frase por brazo. La isla va al final, con su motivo si no cupo. */
export function describeKitchen(plan: KitchenPlan): string[] {
  if (plan.turn && plan.corner) return [...describeCorner(plan, plan.turn, plan.corner), ...describeIsland(plan)];
  const { bases, uppers, row, parts, outlets } = rowOf(plan);
  return [
    `Cocina de ${plan.length} mm en el ${WALL_NAMES[plan.wall]}, desde ${plan.from} mm de la izquierda: ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts[parts.length - 1]}` : parts[0]}.`,
    plan.appliances.length ? `De izquierda a derecha: ${row.join(" · ")}.` : `Bajos: ${bases.map((m) => `${m.name} ${m.params.width}`).join(" · ")}.`,
    ...(uppers.length ? [`Altos: ${uppers.map((m) => `${m.name} ${m.params.width}`).join(" · ")}.`] : []),
    ...counterSentence(plan),
    ...(outlets.length ? [`Tomas nuevas, con protección GFCI: ${outlets.join("; ")}.`] : []),
    ...plan.notes,
    ...describeIsland(plan),
  ];
}

/** El mesón por metro dicho en una frase: material, largo total y piezas, contando la L y la isla. Con el de tablero, nada: se dice como siempre. */
function counterSentence(plan: KitchenPlan): string[] {
  const tops = [...plan.modules, ...(plan.turn?.modules ?? []), ...(plan.island?.modules ?? [])].map((m) => m.params.countertop).filter((c): c is CountertopOptions => !!c && !!c.material && c.material !== "melamine");
  if (!tops.length) return [];
  const m = tops[0].material as Exclude<CountertopMaterial, "melamine">, total = tops.reduce((a, c) => a + (c.span ?? 0) + (c.lead ?? 0), 0), pieces = tops.reduce((a, c) => a + (c.joints?.length ?? 0) + 1, 0);
  return [`${COUNTERTOPS[m].name}: ${total} mm en total, en ${pieces > 1 ? `${pieces} piezas` : "una pieza"}. Se compra por metro y lo corta la tienda.`];
}

/** Las partes de un tramo de cocina: los bajos, los altos, la fila de izquierda a derecha, el resumen y las tomas. */
function rowOf(plan: KitchenPlan) {
  const bases = plan.modules.filter((m) => m.role !== "upper" && m.role !== "tower" && m.role !== "panel"), uppers = plan.modules.filter((m) => m.role === "upper");
  // La torre se dice una vez, por la caja de abajo, aunque sean dos o tres cajas. El costado no es un bajo: se cuenta aparte.
  const towers = plan.modules.filter((m) => m.role === "tower" && m.elevation === 0), panels = plan.modules.filter((m) => m.role === "panel");
  const tramos = [...bases, ...panels].filter((m) => m.params.countertop).length;
  const parts = [`${bases.length} bajo(s) con mesón ${tramos > 1 ? `en ${tramos} tramos` : "corrido"}`, ...(panels.length ? [`${panels.length} ${panels.length > 1 ? "costados" : "costado"}`] : []), ...(plan.appliances.length ? [`${plan.appliances.length} electrodoméstico(s)`] : []), ...(towers.length ? [`${towers.length} ${towers.length > 1 ? "torres" : "torre"}`] : []), ...(uppers.length ? [`${uppers.length} alto(s)`] : [])];
  // El horno no sale aparte: va en el paréntesis de su mueble o de su torre.
  const housed = (m: KitchenModule) => plan.appliances.find((a) => a.elevation > 0 && a.offset >= m.offset && a.offset + a.params.width <= m.offset + m.params.width);
  const row = [
    ...bases.map((m) => ({ at: m.offset, text: `${m.name} ${m.params.width}${housed(m) ? ` (con ${housed(m)!.name})` : ""}` })),
    ...towers.map((m) => ({ at: m.offset, text: `${TOWER_NAME} ${m.params.width}${housed(m) ? ` (con ${housed(m)!.name})` : ""}` })),
    ...panels.map((m) => ({ at: m.offset, text: `Costado ${m.params.width}` })),
    ...plan.appliances.filter((a) => ![...bases, ...towers].some((m) => housed(m) === a)).map((a) => ({ at: a.offset, text: `${a.name} ${a.params.width}${a.existingId ? " (ya estaba)" : ""}` })),
  ].sort((x, y) => x.at - y.at).map((r) => r.text);
  // Tomas nuevas: la de cada aparato con su sitio y su altura, y las del mesón juntas.
  const own = plan.points.filter((p) => p.for), counter = plan.points.filter((p) => !p.for);
  const outlets = [
    ...own.map((p, i) => `${p.for!.toLowerCase()} a ${p.offset}${i ? "" : " mm de la izquierda"} y ${p.height}${i ? "" : " del piso"}`),
    ...(counter.length ? [`${counter.length} sobre el mesón a ${counter[0].height} del piso, a ${listed(counter.map((p) => p.offset))} mm${own.length ? "" : " de la izquierda"}`] : []),
  ];
  return { bases, uppers, row, parts, outlets };
}

/**
 * La cocina en L: el largo de cada brazo contando la esquina, una frase por brazo de izquierda a derecha con su muro, sus bajos y sus altos,
 * las tomas de cada brazo, lo de la esquina y las notas de cada brazo con su muro. Una nota que sale igual en los dos brazos se dice una vez.
 */
function describeCorner(main: KitchenPlan, turn: KitchenPlan, corner: NonNullable<KitchenPlan["corner"]>): string[] {
  const reach = (p: KitchenPlan) => (p === main ? p.length : p.length + CORNER.start);
  const arms = corner.side === "right" ? [main, turn] : [turn, main];
  const said = (p: KitchenPlan) => {
    const { row, uppers } = rowOf(p);
    return `${cap1(WALL_NAMES[p.wall])}, de ${p.from} a ${p.from + p.length} mm: ${row.join(" · ")}${uppers.length ? `; altos: ${uppers.map((m) => `${m.name} ${m.params.width}`).join(" · ")}` : ""}.`;
  };
  const both = main.notes.filter((n) => turn.notes.includes(n));
  const own = (p: KitchenPlan) => p.notes.filter((n) => !both.includes(n)).map((n) => `${cap1(WALL_NAMES[p.wall])}: ${n}`);
  return [
    `Cocina en L de ${reach(arms[0])} y ${reach(arms[1])} mm, con la esquina entre el ${WALL_NAMES[arms[0].wall]} y el ${WALL_NAMES[arms[1].wall]}.`,
    ...arms.map(said),
    ...counterSentence(main),
    ...arms.flatMap((p) => { const { outlets } = rowOf(p); return outlets.length ? [`Tomas nuevas en el ${WALL_NAMES[p.wall]}, con protección GFCI: ${outlets.join("; ")}.`] : []; }),
    ...corner.notes,
    ...both,
    ...own(arms[0]),
    ...own(arms[1]),
  ];
}
