import type {
  Cutout,
  FurnitureModel,
  HardwareItem,
  Joinery,
  Material,
  Millimeters,
  Fixture,
  Panel,
  PanelInstance,
  Placement,
} from "../model/index.js";
import { countStructuralFasteners, hingesPerDoor } from "../joints.js";

export interface CabinetParams {
  width: Millimeters;
  height: Millimeters;
  depth: Millimeters;
  /** Espesor del tablero principal. Por defecto 18 mm (estándar melamina). */
  boardThickness?: Millimeters;
  /** Espesor del fondo (trasera). Por defecto 3 mm (HDF/MDF). */
  backThickness?: Millimeters;
  /** Repisas móviles por cuerpo. Con barra de colgar solo aplican al primer cuerpo. */
  shelves?: number;
  /** Puertas batientes con bisagra cazoleta 35 mm. Más de 2 exige 2 por cuerpo. */
  doors?: number;
  /** Con una sola puerta, de qué lado van las bisagras. Por defecto, a la izquierda. */
  hingeSide?: "left" | "right";
  /** Divisiones verticales: el mueble queda con `dividers + 1` cuerpos de igual ancho. */
  dividers?: number;
  /** Cajones con corredera telescópica, apilados abajo en el primer cuerpo. */
  drawers?: number;
  /** Alto de cada frente de cajón. Por defecto 200 mm. */
  drawerHeight?: Millimeters;
  /** Barra de colgar con maletero encima. Con divisiones va en todos los cuerpos menos el primero. */
  hangingBar?: boolean;
  /** Sistema de unión. Por defecto confirmat (económico y fuerte); minifix para "sin tornillos visibles". */
  joinery?: Joinery;
  /** Zócalo frontal (altura). 0 = sin zócalo. */
  plinthHeight?: Millimeters;
  /**
   * Cubierta sobre el mueble, en el mismo tablero: vuela al frente y puede llevar esquinas redondeadas.
   * Su espesor cuenta dentro de la altura total: el cuerpo del mueble queda más bajo.
   */
  countertop?: CountertopOptions;
  /**
   * El módulo va bajo el mesón corrido de un vecino: su cuerpo baja el espesor del mesón y no lleva cubierta propia.
   * `true` es el mesón del mismo tablero; con otro material, `{ material }` dice cuál, para bajar lo que mide ese.
   */
  underCountertop?: boolean | { material?: CountertopMaterial };
  /**
   * Costado de remate: un solo tablero de pie que cierra la punta de una fila de bajos y sostiene el mesón.
   * Su ancho es el espesor del tablero; no lleva caja, fondo, puertas, cajones ni repisas. Se fija al piso con dos escuadras.
   */
  panelOnly?: boolean;
  /**
   * Esquinero ciego: ese lado del frente no lleva puerta, porque lo tapan los muebles del otro muro de la esquina.
   * Va con una sola puerta en el resto del frente. Si su repisa pasa de 800 mm, lleva un refuerzo debajo del canto del frente.
   */
  blind?: { side: "left" | "right"; width: Millimeters };
  materialId?: string;
  backMaterialId?: string;
  edgeMaterialId?: string;
  name?: string;
}

export interface CountertopOptions {
  /** Cuánto sobresale del frente del mueble (puertas incluidas). Por defecto 20 mm. */
  overhang?: Millimeters;
  /** Radio de las esquinas redondeadas; sin él, esquinas rectas. */
  cornerRadius?: Millimeters;
  /** Redondear las cuatro esquinas (mueble suelto) y no solo las dos del frente. */
  roundAll?: boolean;
  /** Largo total cuando la cubierta sigue sobre los módulos vecinos de la derecha (mesón corrido). Por defecto, el ancho del mueble. */
  span?: Millimeters;
  /** Cuánto arranca antes del costado izquierdo del mueble: el mesón de una esquina que llega a tope hasta el canto del otro. Se suma al largo. */
  lead?: Millimeters;
  /**
   * De qué es: del mismo tablero del mueble (`melamine`, por defecto) o un mesón que se compra por metro y corta la tienda.
   * Su espesor cuenta dentro de la altura total: el cuerpo del mueble baja lo que mide el mesón.
   */
  material?: CountertopMaterial;
  /** Calados: el hueco del lavaplatos y el de la estufa de empotrar. Ver `CountertopCutout`. */
  cutouts?: CountertopCutout[];
  /**
   * Uniones entre piezas, medidas desde el costado izquierdo del mueble, como `x` de los calados. Solo en mesones por metro:
   * sin ellas, el mesón que pasa del largo máximo del material se parte en piezas iguales.
   */
  joints?: Millimeters[];
}

/**
 * Calado pedido en la cubierta de un mueble. `x` se mide a lo largo, desde el costado izquierdo del mueble que lleva la cubierta
 * (en un mesón corrido puede caer sobre un vecino de la derecha); sin él, va centrado en el mueble. `y` es la distancia al canto del frente
 * de la cubierta, 50 por defecto. Sin medidas, las de costumbre para ese ancho de mueble (`defaultCutout`).
 */
export interface CountertopCutout { kind: Cutout["kind"]; x?: Millimeters; y?: Millimeters; width?: Millimeters; depth?: Millimeters }

/** De qué puede ser el mesón: el mismo tablero del mueble, o uno que se compra por metro lineal. */
export type CountertopMaterial = "melamine" | "postformado" | "granito" | "cuarzo";
export type LinearCountertop = Exclude<CountertopMaterial, "melamine">;
/** Mesones por metro: nombre, espesor, fondo máximo, largo máximo de una pieza, si es piedra y su acabado (con él se busca el precio). */
export const COUNTERTOPS: Record<LinearCountertop, { name: string; label: string; thickness: Millimeters; maxDepth: Millimeters; maxLength: Millimeters; stone: boolean; finish: string }> = {
  postformado: { name: "Mesón postformado 28 mm", label: "postformado", thickness: 28, maxDepth: 650, maxLength: 3050, stone: false, finish: "Postformado" },
  granito: { name: "Mesón de granito 20 mm", label: "granito", thickness: 20, maxDepth: 650, maxLength: 3000, stone: true, finish: "Granito" },
  cuarzo: { name: "Mesón de cuarzo 20 mm", label: "cuarzo", thickness: 20, maxDepth: 650, maxLength: 3000, stone: true, finish: "Cuarzo" },
};
const MATERIAL_NAMES: readonly string[] = ["melamine", ...Object.keys(COUNTERTOPS)];
/** El material del modelo para un mesón por metro. */
export const countertopMaterialOf = (m: LinearCountertop): Material => ({ id: `countertop-${m}`, name: COUNTERTOPS[m].name, kind: "countertop", thickness: COUNTERTOPS[m].thickness, finish: COUNTERTOPS[m].finish, linear: { maxLength: COUNTERTOPS[m].maxLength, maxDepth: COUNTERTOPS[m].maxDepth } });
/** Los materiales del modelo: los de siempre y, si el mesón es por metro, el suyo. */
const materialsFor = (p: CabinetParams): Material[] => { const m = p.countertop ? countertopMaterial(p) : "melamine"; return m === "melamine" ? DEFAULT_MATERIALS : [...DEFAULT_MATERIALS, countertopMaterialOf(m)]; };
/** Cómo se dice el material del mesón en una frase: "de melamina", "postformado", "de granito". Con `feminine`, para "cubierta": "postformada". */
export const countertopWords = (m: CountertopMaterial, feminine = false): string => (m === "melamine" ? "de melamina" : m === "postformado" ? (feminine ? "postformada" : "postformado") : `de ${m}`);

/** El material del mesón de un mueble: el de su cubierta o el del mesón corrido que tiene encima. */
export function countertopMaterial(p: Pick<CabinetParams, "countertop" | "underCountertop">): CountertopMaterial {
  const m = p.countertop ? p.countertop.material : typeof p.underCountertop === "object" ? p.underCountertop.material : undefined;
  if (m !== undefined && !MATERIAL_NAMES.includes(m)) throw new Error(`El mesón puede ser de melamina, postformado, granito o cuarzo. Pediste "${m}".`);
  return m ?? "melamine";
}

/** Lo que mide de espesor el mesón que va sobre el mueble: 0 si no lleva. Del mismo tablero, su espesor; si no, el del material. */
export function counterThickness(p: CabinetParams): Millimeters {
  if (!p.countertop && !p.underCountertop) return 0;
  const m = countertopMaterial(p);
  return m === "melamine" ? p.boardThickness ?? 18 : COUNTERTOPS[m].thickness;
}

/**
 * Calados: a 50 del frente; 50 o más hasta el canto de atrás, las puntas de su pieza y una unión; dentro del interior del módulo que lo lleva.
 * Lavaplatos de sobreponer de 80 x 50: hueco de 760 x 440; en un módulo más angosto, el ancho del módulo menos 20 a cada lado, nunca menos de 360.
 * Estufa de empotrar de 60: hueco de 560 x 490, con la misma regla y nunca menos de 400. Esquinas de radio 10, para que gire la caladora.
 */
export const CUTOUT = { front: 50, margin: 50, radius: 10, side: 20, sink: { width: 760, depth: 440, min: 360 }, cooktop: { width: 560, depth: 490, min: 400 } } as const;
export const CUTOUT_NAME: Record<Cutout["kind"], string> = { sink: "Calado del lavaplatos", cooktop: "Calado de la estufa" };
/** Medidas de costumbre del calado sobre un módulo de ese ancho. */
export function defaultCutout(kind: Cutout["kind"], moduleWidth: Millimeters): { width: Millimeters; depth: Millimeters } {
  return { width: Math.min(CUTOUT[kind].width, moduleWidth - 2 * CUTOUT.side), depth: CUTOUT[kind].depth };
}
/** "Calado del lavaplatos 760 x 440, a 50 del frente y a 20 de la izquierda": lo que se marca en la pieza. */
/**
 * La frase de los calados que ya no están en el mesón: " Quité el calado del lavaplatos: ya no cabe.", o "" si no se quitó ninguno.
 * Sin mesón después, no dice nada: lo quitó quien lo pidió.
 */
export function droppedCutoutsNote(before: CountertopOptions | undefined, after: CountertopOptions | undefined): string {
  if (!after) return "";
  const kept = new Set((after.cutouts ?? []).map((c) => JSON.stringify(c)));
  const lost = [...new Set((before?.cutouts ?? []).filter((c) => !kept.has(JSON.stringify(c))).map((c) => c.kind))];
  if (!lost.length) return "";
  const of = lost.map((k) => (k === "sink" ? "del lavaplatos" : "de la estufa"));
  return lost.length > 1 ? ` Quité los calados ${of.join(" y ")}: ya no caben en el mesón.` : ` Quité el calado ${of[0]}: ya no cabe en el mesón.`;
}
export const cutoutText = (c: Cutout): string => `${CUTOUT_NAME[c.kind]} ${c.width} x ${c.depth}, a ${c.y} del frente y a ${c.x} de la izquierda`;

/**
 * Dónde van las uniones de un mesón de `total` mm que sale en piezas de hasta `max`: en el sitio de la lista `spots` (los costados de los módulos)
 * que deja las piezas más parejas, sin quedar a menos de 50 de un calado (`[a, b]`). Si ningún costado sirve, la unión se corre lo justo.
 * Todo se mide desde la punta izquierda del mesón. Devuelve undefined si no hay cómo.
 */
export function pickJoints(total: number, max: number, spots: number[], holes: [number, number][]): number[] | undefined {
  const n = Math.ceil(total / max);
  if (n <= 1) return [];
  const free = (u: number) => u > 0 && u < total && holes.every(([a, b]) => u <= a - CUTOUT.margin || u >= b + CUTOUT.margin);
  const onSpot = new Set(spots.map(Math.round));
  const search = (cands: number[]) => {
    const xs = [...new Set(cands.map(Math.round))].filter(free).sort((a, b) => a - b);
    let best: number[] | undefined, score = Infinity;
    // Gana la que pone más uniones sobre un costado y, entre esas, la de piezas más parejas.
    const go = (from: number, picked: number[]) => {
      if (picked.length === n - 1) {
        if (total - from > max) return;
        const s = picked.reduce((a, u, i) => a + Math.abs(u - (total * (i + 1)) / n) + (onSpot.has(u) ? 0 : 1e6), 0);
        if (s < score) { score = s; best = [...picked]; }
        return;
      }
      for (const u of xs) if (u > from && u - from <= max && total - u <= max * (n - 1 - picked.length)) go(u, [...picked, u]);
    };
    go(0, []);
    return best;
  };
  const corridos = holes.flatMap(([a, b]) => [a - CUTOUT.margin, b + CUTOUT.margin]);
  return search(spots) ?? search([...spots, ...corridos, ...Array.from({ length: n - 1 }, (_, i) => (total * (i + 1)) / n)]);
}

/** Límites del radio de una esquina redondeada: menos de 10 mm no se nota, y no puede pasar de la mitad del lado corto. */
export function assertCornerRadius(radius: number, width: number, depth: number): void {
  if (radius < 10) throw new Error("El radio de las esquinas debe ser de al menos 10 mm.");
  if (radius > Math.min(width, depth) / 2) throw new Error(`El radio de ${radius} mm no cabe: la pieza mide ${width} x ${depth} mm, así que el máximo es ${Math.floor(Math.min(width, depth) / 2)} mm.`);
}

/** Holguras y constantes constructivas estándar en carpintería de melamina. */
export const CABINET_RULES = {
  /** Holgura entre puertas y bordes del mueble. */
  doorGap: 2,
  /** Holgura lateral de las repisas respecto a los costados. */
  shelfSideClearance: 1,
  /** Retranqueo frontal de las repisas respecto al frente. */
  shelfFrontSetback: 10,
  /** Profundidad de la ranura para el fondo. */
  backGrooveDepth: 8,
  /** Distancia de la ranura del fondo al canto trasero. */
  backGrooveOffset: 10,
  /** Luz mínima que se considera para el sistema 32 mm de perforado. */
  system32Pitch: 32,
} as const;

const DEFAULT_MATERIALS: Material[] = [
  {
    id: "melamine-18-white",
    name: "Melamina 18 mm Blanco",
    kind: "board",
    thickness: 18,
    sheet: { width: 1830, height: 2440 },
    finish: "Blanco",
  },
  {
    id: "hdf-3-white",
    name: "HDF 3 mm Blanco",
    kind: "board",
    thickness: 3,
    sheet: { width: 1830, height: 2440 },
    finish: "Blanco",
  },
  {
    id: "edge-pvc-19x0.45-white",
    name: "Tapacanto PVC 19 x 0,45 mm Blanco",
    kind: "edgeband",
    thickness: 0.45,
    finish: "Blanco",
  },
];



/** Repisa más larga que esto, en un esquinero ciego, lleva refuerzo; y el alto de ese listón. */
const BLIND_SHELF_MAX = 800, RAIL_HEIGHT = 60;

/** Cantidad de uniones (cam/tornillo) por junta según la profundidad del mueble. */


/**
 * Genera un mueble de caja: 2 costados, piso, techo y fondo ranurado, con divisiones verticales,
 * repisas, cajones, barra de colgar y puertas opcionales. Con esas opciones cubre gabinetes,
 * bibliotecas, closets, cajoneras y módulos de cocina.
 */
export function generateCabinet(params: CabinetParams): FurnitureModel {
  if (params.panelOnly) return generateEndPanel(params);
  const t = params.boardThickness ?? 18;
  const tb = params.backThickness ?? 3;
  const { width: W, depth: D } = params;
  // Con cubierta, el cuerpo del mueble baja lo que mide ella: la altura pedida es la total.
  const counterT = counterThickness(params);
  const H = params.height - counterT;
  const shelves = params.shelves ?? 0;
  const doors = params.doors ?? 0;
  const dividers = params.dividers ?? 0;
  const drawers = params.drawers ?? 0;
  const drawerH = params.drawerHeight ?? 200;
  const hasBar = params.hangingBar ?? false;
  const joinery: Joinery = params.joinery ?? "confirmat";
  const plinth = params.plinthHeight ?? 0;
  const materialId = params.materialId ?? DEFAULT_MATERIALS[0].id;
  const backMaterialId = params.backMaterialId ?? DEFAULT_MATERIALS[1].id;
  const edgeMaterialId = params.edgeMaterialId ?? DEFAULT_MATERIALS[2].id;

  if (W <= 2 * t || H <= 2 * t || D <= CABINET_RULES.backGrooveOffset + CABINET_RULES.backGrooveDepth) {
    throw new Error("Medidas inválidas: el mueble es más pequeño que el espesor de sus piezas.");
  }

  const R = CABINET_RULES;
  const innerW = W - 2 * t;
  const innerH = H - 2 * t - plinth;
  const bays = dividers + 1;
  const bayW = Math.floor((innerW - dividers * t) / bays);
  if (dividers < 0 || bayW < 150) throw new Error(`Demasiadas divisiones: cada cuerpo quedaría de ${bayW} mm. Deja al menos 150 mm por cuerpo.`);
  if (doors < 0 || doors > 8 || (doors > 2 && doors !== 2 * bays)) {
    throw new Error(`Con ${bays} cuerpo(s) usa 0, 1, 2 o ${2 * bays} puertas (2 por cuerpo); pediste ${doors}.`);
  }
  // Sin cajones: saldrían de todo el ancho por detrás de una puerta angosta y chocarían con el otro muro.
  if (params.blind && (doors !== 1 || dividers > 0 || drawers > 0 || params.blind.width < 0 || W - params.blind.width < 150)) {
    throw new Error(`Un esquinero ciego lleva una sola puerta, sin divisiones ni cajones, y al menos 150 mm de frente para ella: mide ${W} y su lado ciego ${params.blind.width}.`);
  }
  const y0 = plinth + t; // piso interior
  const y1 = H - t; // techo interior
  const zBack = R.backGrooveOffset + tb; // cara frontal del fondo
  const innerDepth = D - zBack;
  const drawersZone = drawers * drawerH;
  if (drawers < 0 || (drawers > 0 && (drawerH < 100 || plinth + drawersZone > H - t))) {
    throw new Error(`No caben ${drawers} cajones de ${drawerH} mm en ${H} mm de alto.`);
  }
  const bayX = (i: number) => t + i * (bayW + t);
  const panels: Panel[] = [];
  const hardware: HardwareItem[] = [];
  const fixtures: Fixture[] = [];

  const place = (x: number, y: number, z: number, normal: Placement["normal"], along?: Placement["along"]): Placement => (along ? { x, y, z, normal, along } : { x, y, z, normal });
  const none = { top: false, bottom: false, left: false, right: false };
  const frontEdge = { top: false, bottom: false, left: false, right: true };

  // Costados: cantos frontales visibles.
  panels.push({ id: "side-left", name: "Costado izquierdo", height: H, width: D, thickness: t, materialId, qty: 1, grain: "along-height", edgeBanding: frontEdge, edgeMaterialId, placement: place(0, 0, 0, "x") });
  panels.push({ ...panels[0], id: "side-right", name: "Costado derecho", placement: place(W - t, 0, 0, "x") });

  // Techo y piso.
  panels.push({ id: "top", name: "Techo", height: innerW, width: D, thickness: t, materialId, qty: 1, grain: "along-height", edgeBanding: frontEdge, edgeMaterialId, placement: place(t, H - t, 0, "y") });
  panels.push({ ...panels[panels.length - 1], id: "bottom", name: "Piso", placement: place(t, plinth, 0, "y") });

  if (plinth > 0) {
    panels.push({ id: "plinth", name: "Zócalo", height: innerW, width: plinth, thickness: t, materialId, qty: 1, grain: "along-height", edgeBanding: none, placement: place(t, 0, D - t - 30, "z", "x"), notes: "Retranqueado 30 mm del frente." });
  }

  // Fondo en ranura: entra 8 mm en cada costado, piso y techo.
  panels.push({
    id: "back", name: "Fondo", height: innerH + 2 * R.backGrooveDepth, width: innerW + 2 * R.backGrooveDepth, thickness: tb, materialId: backMaterialId, qty: 1, grain: "none", edgeBanding: none,
    placement: place(t - R.backGrooveDepth, y0 - R.backGrooveDepth, R.backGrooveOffset, "z"),
    notes: `Ranura de ${R.backGrooveDepth} mm a ${R.backGrooveOffset} mm del canto trasero.`,
  });

  // Divisiones verticales entre piso y techo.
  if (dividers > 0) {
    panels.push({
      id: "divider", name: "División", height: innerH, width: innerDepth, thickness: t, materialId, qty: dividers, grain: "along-height", edgeBanding: frontEdge, edgeMaterialId,
      placement: place(bayX(0) + bayW, y0, zBack, "x"),
      instances: dividers > 1 ? Array.from({ length: dividers }, (_, i) => ({ placement: place(bayX(i) + bayW, y0, zBack, "x") })) : undefined,
    });
  }

  // Reparto de cuerpos: con barra, el primero lleva repisas y cajones y el resto cuelga ropa.
  const all = Array.from({ length: bays }, (_, i) => i);
  const barBays = hasBar ? (bays === 1 ? [0] : all.slice(1)) : [];
  const shelfBays = hasBar ? (bays === 1 ? [] : [0]) : all;
  const overlayDrawers = drawers > 0 && doors === 0;
  // Entrepaño fijo que cierra por arriba la zona de cajones, si queda espacio útil encima.
  const fixedShelfY = plinth + drawersZone - t / 2;
  const hasFixedShelf = drawers > 0 && fixedShelfY + t < y1 - 100;
  const shelfDepth = innerDepth - R.shelfFrontSetback;

  if (shelves > 0 && shelfBays.length > 0) {
    const inst: { placement: Placement }[] = [];
    let firstGap = 0;
    for (const b of shelfBays) {
      const from = b === 0 && hasFixedShelf ? fixedShelfY + t : b === 0 && drawers > 0 ? y1 : y0;
      const gap = (y1 - from) / (shelves + 1);
      if (gap < 60) continue;
      firstGap ||= gap;
      for (let k = 0; k < shelves; k++) inst.push({ placement: place(bayX(b) + R.shelfSideClearance, from + Math.round(gap * (k + 1)), zBack, "y") });
    }
    if (inst.length) {
      panels.push({
        id: "shelf", name: "Repisa", height: bayW - 2 * R.shelfSideClearance, width: shelfDepth, thickness: t, materialId, qty: inst.length, grain: "along-height", edgeBanding: frontEdge, edgeMaterialId,
        placement: inst[0].placement, instances: inst,
        notes: `Separación aprox. ${Math.round(firstGap)} mm; ajustar a múltiplos de ${R.system32Pitch} mm.`,
      });
      hardware.push({ id: "shelf-pin-5", name: "Soporte de repisa 5 mm", qty: inst.length * 4, category: "shelf-pin" });
      // En el esquinero la repisa es larga: un listón de canto bajo su frente la mantiene derecha.
      if (params.blind && bayW - 2 * R.shelfSideClearance > BLIND_SHELF_MAX) {
        const rails = inst.map((u) => ({ placement: place(u.placement.x, u.placement.y - RAIL_HEIGHT, zBack + shelfDepth - t, "z", "x") }));
        panels.push({
          id: "shelf-rail", name: "Refuerzo de repisa", height: bayW - 2 * R.shelfSideClearance, width: RAIL_HEIGHT, thickness: t, materialId, qty: rails.length, grain: "along-height", edgeBanding: { top: false, bottom: true, left: false, right: false }, edgeMaterialId,
          placement: rails[0].placement, instances: rails.length > 1 ? rails : undefined,
          notes: "De canto, bajo el frente de la repisa: se encola y se atornilla desde arriba.",
        });
        hardware.push({ id: "shelf-rail-screw", name: "Tornillo 3,5 x 30 mm para el refuerzo de repisa", qty: rails.length * 4, category: "screw" });
      }
    }
  }

  // Barra de colgar con maletero: repisa fija arriba y el tubo debajo.
  if (barBays.length > 0) {
    const roomy = y1 - y0 >= 900;
    const topShelfY = y1 - 350 - t;
    if (roomy) {
      const inst = barBays.map((b) => ({ placement: place(bayX(b), topShelfY, zBack, "y") }));
      panels.push({ id: "shelf-top", name: "Maletero", height: bayW, width: shelfDepth, thickness: t, materialId, qty: inst.length, grain: "along-height", edgeBanding: frontEdge, edgeMaterialId, placement: inst[0].placement, instances: inst.length > 1 ? inst : undefined, notes: "Repisa fija sobre la barra de colgar." });
    }
    const rodY = (roomy ? topShelfY : y1) - 75;
    const rodZ = zBack + Math.round(innerDepth / 2);
    for (const b of barBays) fixtures.push({ id: `rod-${b + 1}`, name: "Barra de colgar", kind: "rod", box: { min: [bayX(b) + 3, rodY, rodZ - 8], max: [bayX(b) + bayW - 3, rodY + 30, rodZ + 8] } });
    hardware.push({ id: "closet-rod", name: "Tubo de colgar ovalado (m)", qty: Math.ceil((barBays.length * (bayW - 6)) / 1000), category: "closet-rod", spec: { lengthEach: bayW - 6, pieces: barBays.length } });
    hardware.push({ id: "rod-support", name: "Soporte lateral para tubo de colgar", qty: barBays.length * 2, category: "rod-support" });
  }

  // Cajones en el primer cuerpo: caja de 4 lados, fondo de HDF y, si no hay puertas, frente visible.
  if (drawers > 0) {
    const slide = Math.max(250, Math.min(550, Math.floor((innerDepth - 20) / 50) * 50));
    if (slide > innerDepth - 2) throw new Error(`El fondo de ${D} mm no alcanza para correderas de cajón (mínimo 250 mm de corredera).`);
    const boxW = bayW - 26; // 13 mm por lado para la corredera telescópica
    const boxH = drawerH - 50;
    const zb = D - 2 - slide; // la caja llega hasta 2 mm detrás del frente
    const bx = bayX(0) + 13;
    const motion = { kind: "slide" as const, direction: "front" as const, travel: slide, loadKg: 30, softClose: false };
    const sides: PanelInstance[] = [], ends: PanelInstance[] = [], bottoms: PanelInstance[] = [], fronts: PanelInstance[] = [];
    const frontX0 = R.doorGap;
    const frontX1 = (bays > 1 ? t + bayW + t / 2 : W) - R.doorGap;
    for (let i = 0; i < drawers; i++) {
      const by = y0 + 10 + i * drawerH;
      sides.push({ placement: place(bx, by, zb, "x", "z"), motion }, { placement: place(bx + boxW - t, by, zb, "x", "z"), motion });
      ends.push({ placement: place(bx + t, by, zb, "z", "x"), motion }, { placement: place(bx + t, by, zb + slide - t, "z", "x"), motion });
      bottoms.push({ placement: place(bx, by - tb, zb, "y", "z"), motion });
      if (overlayDrawers) fronts.push({ placement: place(frontX0, plinth + R.doorGap + i * drawerH, D, "z", "x"), motion });
    }
    panels.push({ id: "drawer-side", name: "Cajón · costado", height: slide, width: boxH, thickness: t, materialId, qty: sides.length, grain: "along-height", edgeBanding: { top: false, bottom: false, left: true, right: false }, edgeMaterialId, placement: sides[0].placement, motion, instances: sides });
    panels.push({ id: "drawer-end", name: "Cajón · frente interior y trasera", height: boxW - 2 * t, width: boxH, thickness: t, materialId, qty: ends.length, grain: "along-height", edgeBanding: { top: false, bottom: false, left: true, right: false }, edgeMaterialId, placement: ends[0].placement, motion, instances: ends });
    panels.push({ id: "drawer-bottom", name: "Cajón · fondo", height: slide, width: boxW, thickness: tb, materialId: backMaterialId, qty: drawers, grain: "none", edgeBanding: none, placement: bottoms[0].placement, motion, instances: drawers > 1 ? bottoms : undefined });
    if (overlayDrawers) {
      panels.push({ id: "drawer-front", name: "Cajón · frente", height: frontX1 - frontX0, width: drawerH - R.doorGap, thickness: t, materialId, qty: drawers, grain: "along-height", edgeBanding: { top: true, bottom: true, left: true, right: true }, edgeMaterialId, placement: fronts[0].placement, motion, instances: drawers > 1 ? fronts : undefined });
      hardware.push({ id: "handle", name: "Tirador o manilla", qty: drawers, category: "handle" });
    }
    if (hasFixedShelf) {
      panels.push({ id: "shelf-fixed", name: "Entrepaño fijo sobre cajones", height: bayW, width: shelfDepth, thickness: t, materialId, qty: 1, grain: "along-height", edgeBanding: frontEdge, edgeMaterialId, placement: place(bayX(0), fixedShelfY, zBack, "y") });
    }
    hardware.push({ id: `slide-${slide}`, name: `Corredera telescópica ${slide} mm (par)`, qty: drawers, category: "slide", spec: { length: slide, loadKg: 30 } });
    hardware.push({ id: "drawer-screw", name: "Tornillo 3,5 x 16 mm para correderas y cajón", qty: drawers * 20, category: "screw" });
  }

  // Puertas con bisagra cazoleta (overlay completo). Se alternan los ejes: izquierda, derecha, ...
  if (doors > 0) {
    const doorH = H - plinth - 2 * R.doorGap;
    // En el esquinero ciego la puerta cubre solo el frente que no tapa el otro muro.
    const blindW = params.blind?.width ?? 0, doorX = params.blind?.side === "left" ? blindW : 0;
    const doorW = Math.floor((W - blindW - R.doorGap * (doors + 1)) / doors);
    const hinge = (i: number) => ({ kind: "hinge" as const, axis: (doors === 1 && params.hingeSide ? params.hingeSide : i % 2 === 0 ? "left" : "right") as "left" | "right", maxAngleDeg: 110, softClose: false });
    panels.push({
      id: "door", name: doors === 1 ? "Puerta" : doors === 2 ? "Puerta (par)" : "Puerta", height: doorH, width: doorW, thickness: t, materialId, qty: doors, grain: "along-height",
      edgeBanding: { top: true, bottom: true, left: true, right: true }, edgeMaterialId,
      placement: place(doorX + R.doorGap, plinth + R.doorGap, D, "z"),
      motion: hinge(0),
      instances: doors > 1 ? Array.from({ length: doors }, (_, i) => ({ placement: place(R.doorGap + i * (doorW + R.doorGap), plinth + R.doorGap, D, "z"), motion: hinge(i) })) : undefined,
      notes: doors > 1 ? "Ejes alternados: la primera abre con bisagras a la izquierda, la siguiente a la derecha." : params.blind ? `Cubre los ${W - blindW} mm del frente que no quedan ciegos.` : undefined,
    });
    hardware.push({ id: "hinge-35", name: "Bisagra cazoleta 35 mm con base", qty: hingesPerDoor(doorH) * doors, category: "hinge", spec: { cup: 35, overlay: "full" } });
    hardware.push({ id: "handle", name: "Tirador o manilla", qty: doors, category: "handle" });
  }

  // La cantidad sale de la geometría: cada canto que toca una cara, con herrajes según su largo.
  const nFasteners = countStructuralFasteners(panels);
  switch (joinery) {
    case "confirmat":
      hardware.push({ id: "confirmat-7x50", name: "Tornillo confirmat 7 x 50 mm", qty: nFasteners, category: "confirmat" });
      hardware.push({ id: "cap-confirmat", name: "Tapa plástica para confirmat", qty: nFasteners, category: "cap" });
      break;
    case "minifix":
      hardware.push({ id: "minifix-cam-15", name: "Excéntrica minifix 15 mm", qty: nFasteners, category: "cam-lock" });
      hardware.push({ id: "minifix-bolt", name: "Perno minifix (espiga roscada)", qty: nFasteners, category: "cam-lock" });
      hardware.push({ id: "dowel-8x30", name: "Tarugo madera 8 x 30 mm", qty: nFasteners, category: "dowel" });
      break;
    case "dowel":
      hardware.push({ id: "dowel-8x35", name: "Tarugo madera 8 x 35 mm", qty: nFasteners * 2, category: "dowel" });
      hardware.push({ id: "pva-glue", name: "Cola fría PVA (ml)", qty: 100, category: "glue" });
      break;
    case "pocket-screw":
      hardware.push({ id: "pocket-screw-32", name: "Tornillo pocket hole 32 mm", qty: nFasteners, category: "pocket-screw" });
      break;
  }
  hardware.push({ id: "back-screw", name: "Tornillo 3,5 x 16 mm para fondo", qty: Math.max(8, Math.round((2 * (innerW + innerH)) / 150)), category: "screw" });
  if (plinth > 0) hardware.push({ id: "leveling-foot", name: "Pata niveladora", qty: W > 1200 ? 6 : 4, category: "foot" });

  if (params.countertop) {
    const top = countertopPanels(params.countertop, W, D + (doors > 0 || drawers > 0 ? t : 0), H, t, materialId, edgeMaterialId, "Se fija desde adentro, por el techo del mueble.");
    panels.push(...top.panels);
    // La piedra la pone el instalador de la tienda, sobre silicona: no lleva tornillos.
    if (!top.stone) hardware.push({ id: "countertop-screw", name: "Tornillo 4 x 30 mm para fijar la cubierta", qty: Math.max(4, Math.ceil(W / 300) * 2), category: "screw" });
    hardware.push(...top.hardware);
  }
  // Un mismo herraje puede venir de varias partes (tiradores de puertas y de cajones): se suma.
  const merged = new Map<string, HardwareItem>();
  for (const h of hardware) { const cur = merged.get(h.id); if (cur) cur.qty += h.qty; else merged.set(h.id, { ...h }); }
  // Las puertas van al final de la lista para que el orden de armado y de corte sea estable.
  const doorIdx = panels.findIndex((p) => p.id === "door");
  if (doorIdx >= 0) panels.push(...panels.splice(doorIdx, 1));

  const kind = hasBar ? "Closet" : drawers > 0 && doors === 0 && shelves === 0 && dividers === 0 ? "Cajonera" : "Gabinete";
  return {
    id: `cabinet-${W}x${params.height}x${D}`,
    name: params.name ?? `${kind} ${W} x ${params.height} x ${D} mm`,
    dims: { width: W, height: params.height, depth: D },
    joinery,
    panels,
    hardware: [...merged.values()],
    materials: materialsFor(params),
    fixtures: fixtures.length ? fixtures : undefined,
    meta: { generator: "cabinet", params },
  };
}

/**
 * La cubierta sobre un mueble de ancho `W`, con su cara de abajo a `H` del piso. `front` es el fondo hasta el plano de los frentes.
 * Del mismo tablero sale en una pieza, como siempre. Por metro, sale del material pedido, sin tapacanto, y en piezas de hasta su largo máximo.
 * Cada pieza lleva sus calados medidos en ella. Devuelve también si es piedra y los herrajes del calado.
 */
function countertopPanels(c: CountertopOptions, W: number, front: number, H: number, t: number, materialId: string, edgeMaterialId: string, fixing: string): { panels: Panel[]; stone: boolean; hardware: HardwareItem[] } {
  const depth = front + (c.overhang ?? 20);
  // Un mesón corrido arranca en este módulo y sigue sobre los vecinos de su derecha. En una esquina puede arrancar un poco antes, hasta el canto del otro mesón.
  const lead = Math.max(0, c.lead ?? 0), span = Math.max(W, c.span ?? W) + lead;
  if (c.cornerRadius) assertCornerRadius(c.cornerRadius, span, depth);
  const all = !!c.roundAll;
  const mat = countertopMaterial({ countertop: c });
  const linear = mat === "melamine" ? undefined : COUNTERTOPS[mat];
  const ct = linear ? linear.thickness : t;
  const name = span > W ? "Mesón corrido" : "Cubierta";
  const what = name === "Cubierta" ? "La cubierta" : "El mesón";
  const fem = name === "Cubierta";
  if (linear && depth > linear.maxDepth) throw new Error(`${what} ${countertopWords(mat, fem)} llega hasta ${linear.maxDepth} mm de fondo y ${fem ? "esta" : "este"} pide ${depth}.`);

  // Calados en la pieza entera: x desde su punta izquierda. Sin sitio pedido, centrado en el mueble; sin medida pedida, la de costumbre,
  // angostada si hace falta para quedar entre los costados y a 50 de las puntas, nunca menos que el mínimo.
  const holes: Cutout[] = (c.cutouts ?? []).map((k) => {
    const size = defaultCutout(k.kind, W);
    let width = Math.round(k.width ?? size.width), x0: number;
    const dep = Math.round(k.depth ?? size.depth);
    if (k.x !== undefined) x0 = Math.round(k.x);
    else {
      const pad = k.width === undefined ? CUTOUT.side : t, lo = Math.max(pad, -lead + CUTOUT.margin), hi = Math.min(W - pad, span - lead - CUTOUT.margin);
      if (k.width === undefined && hi - lo < width) width = hi - lo;
      x0 = Math.min(Math.max(Math.floor((W - width) / 2), lo), hi - width);
    }
    if (k.width === undefined && width < CUTOUT[k.kind].min) throw new Error(`${CUTOUT_NAME[k.kind]}: no cabe. Sobre este mueble caben ${Math.max(0, width)} mm de ancho y pide ${CUTOUT[k.kind].min} o más.`);
    return { kind: k.kind, x: x0 + lead, y: Math.round(k.y ?? CUTOUT.front), width, depth: dep, radius: CUTOUT.radius };
  });
  for (const h of holes) {
    const label = `${CUTOUT_NAME[h.kind]} de ${h.width} x ${h.depth}`;
    if (h.width < 2 * CUTOUT.radius || h.depth < 2 * CUTOUT.radius) throw new Error(`${label}: es muy pequeño.`);
    if (h.y < CUTOUT.margin || depth - h.y - h.depth < CUTOUT.margin) throw new Error(`${label}: no cabe de fondo. ${what} mide ${depth} y el calado va a ${CUTOUT.front} del frente y a ${CUTOUT.margin} o más del canto de atrás: puede medir hasta ${depth - 2 * CUTOUT.margin}.`);
    if (h.x < CUTOUT.margin || span - h.x - h.width < CUTOUT.margin) throw new Error(`${label}: queda a menos de ${CUTOUT.margin} mm de una punta ${name === "Cubierta" ? "de la cubierta" : "del mesón"}. ${what} mide ${span}.`);
    // Sobre el mueble que la lleva, el calado va entre sus costados.
    const x0 = h.x - lead, x1 = x0 + h.width;
    if (x0 < W && x1 > 0 && (x0 < t || x1 > W - t)) throw new Error(`${label}: no cabe entre los costados del mueble. Mide ${W} y entre sus costados quedan ${W - 2 * t} mm.`);
  }
  holes.forEach((a, i) => holes.slice(i + 1).forEach((b) => { if (a.x < b.x + b.width && b.x < a.x + a.width) throw new Error(`${CUTOUT_NAME[a.kind]} y ${CUTOUT_NAME[b.kind].toLowerCase()} se montan uno sobre otro.`); }));

  // Piezas: por metro, hasta el largo máximo del material. Las uniones pedidas se miden desde el costado izquierdo del mueble.
  let joints: number[] = [];
  if (linear) {
    const asked = (c.joints ?? []).map((j) => Math.round(j) + lead).filter((j) => j > 0 && j < span).sort((a, b) => a - b);
    const got = asked.length ? asked : pickJoints(span, linear.maxLength, [], holes.map((h) => [h.x, h.x + h.width]));
    if (!got) throw new Error(`${what} ${countertopWords(mat, fem)} mide ${span} mm y sale en piezas de hasta ${linear.maxLength}: no hay dónde unirlas sin pasar por un calado.`);
    joints = got;
  }
  const cuts = [0, ...joints, span];
  const n = cuts.length - 1;
  for (let i = 0; i < n; i++) if (linear && cuts[i + 1] - cuts[i] > linear.maxLength) throw new Error(`${what} ${countertopWords(mat, fem)} sale en piezas de hasta ${linear.maxLength} mm y una mediría ${cuts[i + 1] - cuts[i]}.`);
  if (n > 1 && c.cornerRadius) throw new Error(`Una cubierta con esquinas redondeadas va en una sola pieza, y esta ${countertopWords(mat, true)} saldría en ${n}.`);
  for (const h of holes) {
    const k = cuts.findIndex((u, i) => i < n && h.x >= u && h.x < cuts[i + 1]);
    if (k < 0 || h.x + h.width > cuts[k + 1]) throw new Error(`${CUTOUT_NAME[h.kind]}: queda sobre la unión de dos piezas del mesón.`);
    if ((k > 0 && h.x - cuts[k] < CUTOUT.margin) || (k < n - 1 && cuts[k + 1] - h.x - h.width < CUTOUT.margin)) throw new Error(`${CUTOUT_NAME[h.kind]}: queda a menos de ${CUTOUT.margin} mm de la unión de dos piezas del mesón.`);
  }

  const matId = linear ? `countertop-${mat}` : materialId;
  const fix = !linear ? fixing : linear.stone ? "Lo pone el instalador de la tienda, sobre silicona y sin tornillos." : fixing;
  const panels: Panel[] = [];
  for (let i = 0; i < n; i++) {
    const a = cuts[i], b = cuts[i + 1];
    const own = holes.filter((h) => h.x >= a && h.x < b).map((h) => ({ ...h, x: h.x - a }));
    const note = linear
      ? `Vuela ${c.overhang ?? 20} mm del frente. Lo corta la tienda.${n > 1 ? ` Va unida a${i > 0 ? " la pieza anterior" : ""}${i > 0 && i < n - 1 ? " y a" : ""}${i < n - 1 ? " la siguiente" : ""}.` : ""} ${fix}`
      : `Vuela ${c.overhang ?? 20} mm del frente. ${fixing}${c.cornerRadius ? ` Redondear ${all ? "las 4 esquinas" : "las 2 esquinas del frente"} a R${c.cornerRadius} después del corte.` : ""}`;
    panels.push({
      id: i === 0 ? "countertop" : `countertop-${i + 1}`, name: n > 1 ? `${name} · pieza ${i + 1} de ${n}` : name, height: b - a, width: depth, thickness: ct, materialId: matId, qty: 1, grain: "along-height",
      // "right" es el canto del frente y "left" el de atrás, que solo se enchapa si el mueble va suelto. Un mesón por metro viene terminado: no lleva tapacanto.
      edgeBanding: linear ? { top: false, bottom: false, left: false, right: false } : { top: true, bottom: true, left: all, right: true }, ...(linear ? {} : { edgeMaterialId }),
      placement: { x: a - lead, y: H, z: 0, normal: "y" },
      ...(c.cornerRadius ? { cornerRadius: c.cornerRadius, roundedCorners: all ? "all" as const : "front" as const } : {}),
      notes: note,
      ...(own.length ? { cutouts: own } : {}),
    });
  }
  // El canto del calado del lavaplatos se sella con silicona: el agua hincha el tablero. En piedra lo hace el instalador.
  const sinks = holes.filter((h) => h.kind === "sink").length;
  const hardware: HardwareItem[] = sinks && !linear?.stone ? [{ id: "sink-silicone", name: "Silicona sanitaria para el calado del lavaplatos (tubo)", qty: sinks, category: "sealant" }] : [];
  return { panels, stone: !!linear?.stone, hardware };
}

/** Lo que dice el error cuando a un costado de remate se le pide algo de un mueble de caja. */
export const END_PANEL_PARTS = "Un costado de remate es un solo tablero: no lleva puertas, cajones, repisas, divisiones, barra ni zócalo.";

/**
 * Costado de remate: un tablero de pie, contra el muro, que cierra la punta de una fila de bajos, tapa el costado de un aparato y sostiene el mesón.
 * Mide de ancho lo que mide el tablero. Con mesón encima, su alto baja el espesor del mesón, como el de un bajo. Va con su canto del frente enchapado,
 * dos escuadras para fijarlo al piso, sus tornillos, y dos tornillos para el mesón.
 */
function generateEndPanel(params: CabinetParams): FurnitureModel {
  const t = params.boardThickness ?? 18;
  const { width: W, depth: D } = params;
  const H = params.height - counterThickness(params);
  if (W !== t) throw new Error(`Un costado de remate es un solo tablero: mide ${t} mm de ancho, lo que mide el tablero. Pediste ${W}.`);
  if (params.doors || params.drawers || params.shelves || params.dividers || params.hangingBar || params.plinthHeight) throw new Error(END_PANEL_PARTS);
  if (H < 100 || D < 100) throw new Error("Medidas inválidas: un costado de remate mide al menos 100 mm de alto y de fondo.");
  const materialId = params.materialId ?? DEFAULT_MATERIALS[0].id;
  const edgeMaterialId = params.edgeMaterialId ?? DEFAULT_MATERIALS[2].id;
  const panels: Panel[] = [{
    id: "end-panel", name: "Costado de remate", height: H, width: D, thickness: t, materialId, qty: 1, grain: "along-height",
    edgeBanding: { top: false, bottom: false, left: false, right: true }, edgeMaterialId, placement: { x: 0, y: 0, z: 0, normal: "x" },
    notes: "Canto enchapado al frente. Va de pie contra el muro, a ras de los frentes de los bajos.",
  }];
  const top = params.countertop ? countertopPanels(params.countertop, W, D, H, t, materialId, edgeMaterialId, "Sobre el costado se fija con dos tornillos en diagonal.") : undefined;
  if (top) panels.push(...top.panels);
  const mat = countertopMaterial(params);
  const hardware: HardwareItem[] = [
    { id: "angle-bracket", name: "Escuadra metálica de 40 mm", qty: 2, category: "bracket" },
    { id: "bracket-screw", name: "Tornillo 3,5 x 16 mm para las escuadras", qty: 4, category: "screw" },
    // Un mesón de piedra no se atornilla: lo pone el instalador de la tienda.
    ...(mat !== "melamine" && COUNTERTOPS[mat].stone ? [] : [{ id: "countertop-screw", name: "Tornillo 4 x 30 mm para fijar el mesón al costado", qty: 2, category: "screw" }]),
    ...(top?.hardware ?? []),
  ];
  return {
    id: `end-panel-${D}x${params.height}`,
    name: params.name ?? "Costado de remate",
    dims: { width: W, height: params.height, depth: D },
    // Sin uniones de caja: las escuadras van por la cara que no se ve.
    joinery: params.joinery ?? "minifix",
    panels,
    hardware,
    materials: materialsFor(params),
    meta: { generator: "cabinet", params },
  };
}
