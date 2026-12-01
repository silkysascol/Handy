import type { Cutout, FurnitureModel, Material, Millimeters, Panel } from "./model/index.js";
import { mmToM2 } from "./model/index.js";
import { buildCutPlan } from "./cutplan.js";

export interface CutlistRow {
  name: string;
  qty: number;
  height: Millimeters;
  width: Millimeters;
  thickness: Millimeters;
  materialId: string;
  grain: Panel["grain"];
  /** Cantos a enchapar en notación L (largo) / A (ancho): p.ej. "1L" , "2L 1A". */
  edges: string;
  /** Metros lineales de tapacanto para esta fila (todas las unidades). */
  edgeBandMeters: number;
  /** Calados de la pieza (lavaplatos, estufa), medidos en ella. */
  cutouts?: Cutout[];
}

/** Un mesón que se compra por metro: sus piezas, con sus calados, y los metros que se piden. */
export interface CountertopRun {
  materialId: string;
  name: string;
  thickness: Millimeters;
  finish?: string;
  pieces: { panelId: string; name: string; length: Millimeters; depth: Millimeters; cutouts: Cutout[] }[];
  /** Metros a pedir: el largo de cada tramo redondeado hacia arriba a 10 cm, sumado. */
  meters: number;
}

export interface MaterialSummary {
  materialId: string;
  thickness: Millimeters;
  /** Área neta de piezas, m². */
  areaM2: number;
  /** Tableros a comprar según el plano de corte (o por área más desperdicio si alguna pieza no cabe). */
  sheetsEstimate: number;
}

export interface Cutlist {
  rows: CutlistRow[];
  materials: MaterialSummary[];
  edgeBandMeters: Record<string, number>;
  /** Desperdicio usado solo en el cálculo de respaldo por área (0.15 = 15 %). */
  wasteFactor: number;
  /** Mesones por metro (postformado, granito, cuarzo): no salen de un tablero ni llevan tapacanto. Uno por material. */
  countertops: CountertopRun[];
}

/** La pieza es de un mesón que se compra por metro y corta la tienda: no entra al plano de corte ni a la cuenta de tableros. */
export const isLinearPiece = (p: Panel, materials: Material[]): boolean => materials.find((m) => m.id === p.materialId)?.kind === "countertop";
/** Las piezas de un mismo mesón comparten el id, salvo el número de pieza: "countertop", "countertop-2". */
const runOf = (id: string) => id.replace(/(countertop)-\d+$/, "$1");

/** Mesones por metro del modelo, por material: cada tramo se pide redondeado hacia arriba a 10 cm. */
export function countertopRuns(model: FurnitureModel): CountertopRun[] {
  const out = new Map<string, CountertopRun & { tramos: Map<string, number> }>();
  for (const p of model.panels) {
    if (!isLinearPiece(p, model.materials)) continue;
    const mat = model.materials.find((m) => m.id === p.materialId)!;
    const run = out.get(mat.id) ?? { materialId: mat.id, name: mat.name, thickness: p.thickness, ...(mat.finish ? { finish: mat.finish } : {}), pieces: [], meters: 0, tramos: new Map<string, number>() };
    for (let i = 0; i < p.qty; i++) run.pieces.push({ panelId: p.id, name: p.name, length: p.height, depth: p.width, cutouts: p.cutouts ?? [] });
    run.tramos.set(runOf(p.id), (run.tramos.get(runOf(p.id)) ?? 0) + p.height * p.qty);
    out.set(mat.id, run);
  }
  return [...out.values()].map(({ tramos, ...r }) => ({ ...r, meters: [...tramos.values()].reduce((a, l) => a + Math.ceil(l / 100), 0) / 10 }));
}

function edgeNotation(p: Panel): string {
  const longs = Number(p.edgeBanding.left) + Number(p.edgeBanding.right);
  const shorts = Number(p.edgeBanding.top) + Number(p.edgeBanding.bottom);
  const parts: string[] = [];
  if (longs) parts.push(`${longs}L`);
  if (shorts) parts.push(`${shorts}A`);
  return parts.join(" ") || "-";
}

function edgeMeters(p: Panel): number {
  const perUnit =
    (Number(p.edgeBanding.left) + Number(p.edgeBanding.right)) * p.height +
    (Number(p.edgeBanding.top) + Number(p.edgeBanding.bottom)) * p.width;
  // Cada esquina redondeada cambia dos tramos rectos de largo R por un arco de un cuarto de círculo.
  const corners = p.cornerRadius ? (p.roundedCorners === "all" ? 4 : 2) : 0;
  const rounded = corners * (p.cornerRadius ?? 0) * (2 - Math.PI / 2);
  return (Math.max(0, perUnit - rounded) * p.qty) / 1000;
}

/** Genera la lista de corte y el resumen de materiales de un mueble. */
export function buildCutlist(model: FurnitureModel, wasteFactor = 0.15): Cutlist {
  // El mesón por metro no es del tablero: va aparte, en `countertops`.
  const board = model.panels.filter((p) => !isLinearPiece(p, model.materials));
  const rows: CutlistRow[] = board.map((p) => ({
    name: p.name,
    qty: p.qty,
    height: p.height,
    width: p.width,
    thickness: p.thickness,
    materialId: p.materialId,
    grain: p.grain,
    edges: edgeNotation(p),
    edgeBandMeters: Number(edgeMeters(p).toFixed(2)),
    ...(p.cutouts?.length ? { cutouts: p.cutouts } : {}),
  }));

  const byMaterial = new Map<string, MaterialSummary>();
  for (const p of board) {
    const key = p.materialId;
    const entry = byMaterial.get(key) ?? { materialId: key, thickness: p.thickness, areaM2: 0, sheetsEstimate: 0 };
    entry.areaM2 += mmToM2(p.height, p.width) * p.qty;
    byMaterial.set(key, entry);
  }
  // Tableros a comprar: los que resultan de acomodar las piezas (plano de corte), no un porcentaje sobre el área.
  const plan = buildCutPlan(model);
  for (const entry of byMaterial.values()) {
    const mat = model.materials.find((m) => m.id === entry.materialId);
    const sheetArea = mat?.sheet ? mmToM2(mat.sheet.width, mat.sheet.height) : (1830 * 2440) / 1e6;
    entry.areaM2 = Number(entry.areaM2.toFixed(3));
    const nested = plan.totals.find((t) => t.materialId === entry.materialId)?.sheets;
    entry.sheetsEstimate = nested && !plan.oversize.length ? nested : Math.ceil((entry.areaM2 * (1 + wasteFactor)) / sheetArea);
  }

  const edgeBandMeters: Record<string, number> = {};
  for (const p of board) {
    const m = edgeMeters(p);
    if (m > 0) {
      const key = p.edgeMaterialId ?? "edgeband";
      edgeBandMeters[key] = Number(((edgeBandMeters[key] ?? 0) + m).toFixed(2));
    }
  }

  return { rows, materials: [...byMaterial.values()], edgeBandMeters, wasteFactor, countertops: countertopRuns(model) };
}
