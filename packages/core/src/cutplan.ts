import type { Cutout, FurnitureModel, Material, Millimeters, Panel } from "./model/index.js";
import { cutoutText } from "./generators/cabinet.js";
import { countertopRuns, isLinearPiece } from "./cutlist.js";
import { roundingSection } from "./rounding.js";
import { planBars } from "./barcut.js";

/**
 * Plano de corte: acomoda las piezas en tableros enteros para saber cuántos comprar de verdad
 * y entregar a la tienda un despiece que la sierra pueda seguir (cortes de lado a lado).
 * Algoritmo por franjas: ordena por alto, llena franjas horizontales de izquierda a derecha y
 * aprovecha el sobrante de cada columna apilando piezas más bajas.
 */
export interface CutPlanOptions {
  /** Ancho del disco de la sierra. */
  kerf?: Millimeters;
  /** Refilado: margen que se pierde en cada borde del tablero. */
  trim?: Millimeters;
  /** Formato cuando el material no declara el suyo. */
  defaultSheet?: { width: Millimeters; height: Millimeters };
}

export interface PlacedPiece {
  panelId: string;
  name: string;
  /** Posición de la esquina inferior izquierda dentro del tablero. */
  x: Millimeters;
  y: Millimeters;
  /** Medidas tal como quedan en el tablero. */
  w: Millimeters;
  h: Millimeters;
  rotated: boolean;
  /** Huecos de la pieza (calados), ya en coordenadas del tablero: para dibujar su contorno. */
  holes?: { x: Millimeters; y: Millimeters; w: Millimeters; h: Millimeters; r: Millimeters }[];
}

export interface SheetPlan {
  materialId: string;
  materialName: string;
  thickness: Millimeters;
  width: Millimeters;
  height: Millimeters;
  pieces: PlacedPiece[];
  /** Porcentaje del tablero ocupado por piezas. */
  usedPct: number;
  /** El retal rectangular más grande que queda libre y sirve para otro proyecto. */
  offcut?: { x: Millimeters; y: Millimeters; w: Millimeters; h: Millimeters };
}

export interface CutPlan {
  sheets: SheetPlan[];
  /** Tableros por material. */
  totals: { materialId: string; materialName: string; thickness: Millimeters; sheets: number; usedPct: number }[];
  /** Piezas que no caben en un tablero ni girándolas. */
  oversize: { panelId: string; name: string; width: Millimeters; height: Millimeters }[];
  kerf: Millimeters;
  trim: Millimeters;
  /** Cuántos acomodos distintos se probaron por material antes de quedarse con el mejor. */
  layoutsTried: number;
}

interface Piece { panelId: string; name: string; w: number; h: number; canRotate: boolean; rotated: boolean }
interface Strip { y: number; h: number; columns: { x: number; w: number; usedH: number }[]; usedW: number }

const WOODY = /roble|nogal|cedro|madera|wood|oak|walnut|teca|wengue|haya|pino/i;

/** Una pieza se puede girar si el decorado no tiene veta o la pieza no la exige. */
function canRotate(panel: Panel, material?: Material): boolean {
  if (panel.grain === "none") return true;
  return !WOODY.test(`${material?.finish ?? ""} ${material?.name ?? ""}`);
}

type Packed = { sheets: PlacedPiece[][]; oversize: Piece[] };

/** Órdenes de entrada que se prueban: cada uno llena distinto las franjas. */
const ORDERS: ((a: Piece, b: Piece) => number)[] = [
  (a, b) => b.h - a.h || b.w - a.w,
  (a, b) => b.w - a.w || b.h - a.h,
  (a, b) => b.w * b.h - a.w * a.h,
  (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
];

/** El retal libre más grande de un tablero: la franja de arriba o la de la derecha, la que tenga más área. */
function largestOffcut(placed: PlacedPiece[], W: number, H: number, kerf: number): { x: number; y: number; w: number; h: number } | undefined {
  const maxY = Math.max(0, ...placed.map((p) => p.y + p.h)), maxX = Math.max(0, ...placed.map((p) => p.x + p.w));
  const top = { x: 0, y: maxY + kerf, w: W, h: H - maxY - kerf }, right = { x: maxX + kerf, y: 0, w: W - maxX - kerf, h: H };
  const best = top.w * Math.max(top.h, 0) >= right.h * Math.max(right.w, 0) ? top : right;
  return best.w >= 150 && best.h >= 150 ? best : undefined;
}

/**
 * Prueba varios acomodos (cuatro órdenes de entrada, con las franjas a lo ancho y a lo largo del tablero)
 * y se queda con el que usa menos tableros; si empatan, con el que deja el retal más grande en el último.
 * Todos son cortes de lado a lado, que es lo que hace una sierra de tableros.
 */
function bestPack(pieces: Piece[], W: number, H: number, kerf: number): Packed & { tried: number } {
  let best: Packed | undefined, bestScore: number[] = [];
  let tried = 0;
  for (const across of [false, true]) for (const order of ORDERS) {
    tried++;
    let r: Packed;
    if (!across) r = packMaterial(pieces, W, H, kerf, order);
    else {
      // Mismo algoritmo con el tablero acostado: las franjas quedan a lo largo.
      const t = packMaterial(pieces.map((p) => ({ ...p, w: p.h, h: p.w })), H, W, kerf, order);
      r = { sheets: t.sheets.map((sh) => sh.map((p) => ({ ...p, x: p.y, y: p.x, w: p.h, h: p.w }))), oversize: t.oversize.map((p) => ({ ...p, w: p.h, h: p.w })) };
    }
    const last = r.sheets[r.sheets.length - 1];
    const off = last ? largestOffcut(last, W, H, kerf) : undefined;
    const score = [r.oversize.length, r.sheets.length, -(off ? off.w * off.h : 0)];
    const at = score.findIndex((v, i) => v !== bestScore[i]);
    if (!best || (at >= 0 && score[at] < bestScore[at])) { best = r; bestScore = score; }
  }
  return { ...best!, tried };
}

/**
 * Los calados de la pieza dentro de ella, ya puesta: sin girar, su largo va en vertical (abajo su punta izquierda) y su canto del frente a la derecha;
 * girada, el largo va en horizontal y el frente arriba.
 */
function withHoles(cutouts: Cutout[] | undefined, placed: PlacedPiece): PlacedPiece {
  if (!cutouts?.length) return placed;
  const holes = cutouts.map((c) => (placed.rotated
    ? { x: placed.x + c.x, y: placed.y + placed.h - c.y - c.depth, w: c.width, h: c.depth, r: c.radius ?? 0 }
    : { x: placed.x + placed.w - c.y - c.depth, y: placed.y + c.x, w: c.depth, h: c.width, r: c.radius ?? 0 }));
  return { ...placed, holes };
}

function packMaterial(pieces: Piece[], W: number, H: number, kerf: number, order: (a: Piece, b: Piece) => number = ORDERS[0]): Packed {
  const oversize: Piece[] = [];
  const todo: Piece[] = [];
  for (const p of pieces) {
    const fits = p.w <= W && p.h <= H, fitsRot = p.canRotate && p.h <= W && p.w <= H;
    if (!fits && !fitsRot) { oversize.push(p); continue; }
    // Orientación de partida: el lado largo en vertical si se puede, para franjas altas y bien llenas.
    const stand = p.canRotate && ((p.w > p.h && p.w <= H && p.h <= W) || !fits);
    todo.push(stand ? { ...p, w: p.h, h: p.w, rotated: true } : p);
  }
  todo.sort(order);

  const sheets: { strips: Strip[]; usedH: number; placed: PlacedPiece[] }[] = [];

  for (const p of todo) {
    let done = false;
    const options: { w: number; h: number; rotated: boolean }[] = [{ w: p.w, h: p.h, rotated: p.rotated }];
    if (p.canRotate && p.w !== p.h) options.push({ w: p.h, h: p.w, rotated: !p.rotated });

    for (const sheet of sheets) {
      // 1) Apilar sobre una columna existente de alguna franja.
      for (const strip of sheet.strips) {
        for (const col of strip.columns) {
          const o = options.find((x) => x.w <= col.w && col.usedH + kerf + x.h <= strip.h);
          if (!o) continue;
          sheet.placed.push({ panelId: p.panelId, name: p.name, x: col.x, y: strip.y + col.usedH + kerf, w: o.w, h: o.h, rotated: o.rotated });
          col.usedH += kerf + o.h;
          done = true; break;
        }
        if (done) break;
        // 2) Nueva columna a la derecha en la franja.
        const o = options.find((x) => x.h <= strip.h && strip.usedW + (strip.columns.length ? kerf : 0) + x.w <= W);
        if (o) {
          const x = strip.usedW + (strip.columns.length ? kerf : 0);
          strip.columns.push({ x, w: o.w, usedH: o.h });
          strip.usedW = x + o.w;
          sheet.placed.push({ panelId: p.panelId, name: p.name, x, y: strip.y, w: o.w, h: o.h, rotated: o.rotated });
          done = true; break;
        }
      }
      if (done) break;
      // 3) Nueva franja en este tablero.
      const y = sheet.usedH + (sheet.strips.length ? kerf : 0);
      const o = options.find((x) => x.w <= W && y + x.h <= H);
      if (o) {
        sheet.strips.push({ y, h: o.h, columns: [{ x: 0, w: o.w, usedH: o.h }], usedW: o.w });
        sheet.usedH = y + o.h;
        sheet.placed.push({ panelId: p.panelId, name: p.name, x: 0, y, w: o.w, h: o.h, rotated: o.rotated });
        done = true; break;
      }
    }
    if (!done) {
      const o = options.find((x) => x.w <= W && x.h <= H)!;
      sheets.push({ strips: [{ y: 0, h: o.h, columns: [{ x: 0, w: o.w, usedH: o.h }], usedW: o.w }], usedH: o.h, placed: [{ panelId: p.panelId, name: p.name, x: 0, y: 0, w: o.w, h: o.h, rotated: o.rotated }] });
    }
  }
  return { sheets: sheets.map((s) => s.placed), oversize };
}

export function buildCutPlan(model: FurnitureModel, options: CutPlanOptions = {}): CutPlan {
  const kerf = options.kerf ?? 3, trim = options.trim ?? 10;
  const fallback = options.defaultSheet ?? { width: 1830, height: 2440 };
  const groups = new Map<string, { material?: Material; thickness: number; pieces: Piece[] }>();
  for (const panel of model.panels) {
    // El mesón por metro lo corta la tienda de piedra o de postformado: no va en el plano de los tableros.
    if (isLinearPiece(panel, model.materials)) continue;
    const material = model.materials.find((m) => m.id === panel.materialId);
    const g = groups.get(panel.materialId) ?? { material, thickness: panel.thickness, pieces: [] };
    for (let i = 0; i < panel.qty; i++) {
      // En la lista de corte `height` es el largo (dirección de la veta) y `width` el ancho.
      g.pieces.push({ panelId: panel.id, name: panel.qty > 1 ? `${panel.name} ${i + 1}/${panel.qty}` : panel.name, w: panel.width, h: panel.height, canRotate: canRotate(panel, material), rotated: false });
    }
    groups.set(panel.materialId, g);
  }

  const plan: CutPlan = { sheets: [], totals: [], oversize: [], kerf, trim, layoutsTried: 0 };
  for (const [materialId, g] of groups) {
    const sheet = g.material?.sheet ?? fallback;
    const W = sheet.width - 2 * trim, H = sheet.height - 2 * trim;
    const { sheets, oversize, tried } = bestPack(g.pieces, W, H, kerf);
    plan.layoutsTried = Math.max(plan.layoutsTried, tried);
    const name = g.material?.name ?? materialId;
    let usedTotal = 0;
    for (const pieces of sheets) {
      const used = pieces.reduce((a, p) => a + p.w * p.h, 0);
      usedTotal += used;
      const off = largestOffcut(pieces, W, H, kerf);
      plan.sheets.push({ materialId, materialName: name, thickness: g.thickness, width: sheet.width, height: sheet.height, pieces: pieces.map((p) => withHoles(model.panels.find((x) => x.id === p.panelId)?.cutouts, { ...p, x: p.x + trim, y: p.y + trim })), usedPct: Math.round((used / (sheet.width * sheet.height)) * 100), ...(off ? { offcut: { x: off.x + trim, y: off.y + trim, w: off.w, h: off.h } } : {}) });
    }
    plan.totals.push({ materialId, materialName: name, thickness: g.thickness, sheets: sheets.length, usedPct: sheets.length ? Math.round((usedTotal / (sheets.length * sheet.width * sheet.height)) * 100) : 0 });
    plan.oversize.push(...oversize.map((p) => ({ panelId: p.panelId, name: p.name, width: p.w, height: p.h })));
  }
  return plan;
}

const escXml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Dibujo del plano de corte, escala 1:5: un tablero debajo de otro. Cada pieza lleva un número y sus
 * medidas; la leyenda de la derecha dice qué pieza es cada número.
 */
export function cutPlanSvg(plan: CutPlan): string {
  const S = 0.2, pad = 24, legendX = pad + 1830 * S + 28, lineH = 15;
  const width = legendX + 380;
  let y = pad;
  const body: string[] = [];
  for (const s of plan.sheets) {
    const sameMaterial = plan.sheets.filter((x) => x.materialId === s.materialId);
    body.push(`<text x="${pad}" y="${y + 14}" font-size="15" font-weight="700">Tablero ${sameMaterial.indexOf(s) + 1} de ${sameMaterial.length} · ${escXml(s.materialName)}</text>`);
    body.push(`<text x="${pad}" y="${y + 31}" font-size="12" fill="#56606a">${s.width} x ${s.height} mm · ocupado ${s.usedPct} % · ${s.pieces.length} piezas</text>`);
    const top = y + 42;
    body.push(`<rect x="${pad}" y="${top}" width="${s.width * S}" height="${s.height * S}" fill="#efece4" stroke="#1b1f23" stroke-width="1.5"/>`);
    if (s.offcut) {
      const o = s.offcut, ox = pad + o.x * S, oy = top + (s.height - o.y - o.h) * S;
      body.push(`<rect x="${ox.toFixed(1)}" y="${oy.toFixed(1)}" width="${(o.w * S).toFixed(1)}" height="${(o.h * S).toFixed(1)}" fill="none" stroke="#56606a" stroke-width="1" stroke-dasharray="6 4"/>`);
      body.push(`<text x="${(ox + (o.w * S) / 2).toFixed(1)}" y="${(oy + (o.h * S) / 2 + 4).toFixed(1)}" font-size="11" text-anchor="middle" fill="#56606a">Retal ${o.w} x ${o.h}</text>`);
    }
    // Orden de lectura: de arriba a abajo y de izquierda a derecha, como se ve en el dibujo.
    const ordered = [...s.pieces].sort((a, b) => b.y + b.h - (a.y + a.h) || a.x - b.x);
    ordered.forEach((p, i) => {
      // El SVG crece hacia abajo; el tablero se dibuja con el origen abajo a la izquierda.
      const px = pad + p.x * S, py = top + (s.height - p.y - p.h) * S, pw = p.w * S, ph = p.h * S;
      body.push(`<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${pw.toFixed(1)}" height="${ph.toFixed(1)}" fill="#ffffff" stroke="#1b1f23" stroke-width="1"/>`);
      // El contorno de cada calado, a trazos, dentro de su pieza.
      for (const h of p.holes ?? []) body.push(`<rect class="hole" x="${(pad + h.x * S).toFixed(1)}" y="${(top + (s.height - h.y - h.h) * S).toFixed(1)}" width="${(h.w * S).toFixed(1)}" height="${(h.h * S).toFixed(1)}" rx="${(h.r * S).toFixed(1)}" fill="#efece4" stroke="#8c1d18" stroke-width="1" stroke-dasharray="4 2"/>`);
      const big = pw >= 44 && ph >= 30;
      body.push(`<text x="${(px + pw / 2).toFixed(1)}" y="${(py + ph / 2 + (big ? -1 : 4)).toFixed(1)}" font-size="${big ? 13 : 10}" font-weight="700" text-anchor="middle">${i + 1}</text>`);
      // Siempre largo x ancho de la pieza, aunque en el tablero vaya girada.
      const dims = p.rotated ? `${p.w} x ${p.h}` : `${p.h} x ${p.w}`;
      if (big) body.push(`<text x="${(px + pw / 2).toFixed(1)}" y="${(py + ph / 2 + 12).toFixed(1)}" font-size="9" text-anchor="middle" font-family="monospace">${dims.replace(/ /g, "")}</text>`);
      body.push(`<text x="${legendX}" y="${top + 12 + i * lineH}" font-size="11"><tspan font-weight="700">${i + 1}</tspan>  ${escXml(p.name)}  <tspan font-family="monospace" fill="#56606a">${dims}${p.rotated ? " ↻" : ""}</tspan></text>`);
    });
    y = top + Math.max(s.height * S, 12 + ordered.length * lineH) + 34;
  }
  if (plan.oversize.length) { body.push(`<text x="${pad}" y="${y + 14}" font-size="13" fill="#8c1d18">No caben en un tablero: ${escXml(plan.oversize.map((o) => `${o.name} (${o.height} x ${o.width})`).join(", "))}</text>`); y += 30; }
  const height = y + 30;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Helvetica, Arial, sans-serif" fill="#1b1f23">\n<rect width="100%" height="100%" fill="#ffffff"/>\n${body.join("\n")}\n<text x="${pad}" y="${height - 12}" font-size="11" fill="#56606a">Handy · escala 1:5 · disco ${plan.kerf} mm · refilado ${plan.trim} mm por borde · medidas en mm, largo x ancho · ↻ pieza girada</text>\n</svg>\n`;
}

/** Despiece en CSV para la tienda: una fila por pieza distinta, con cantos a enchapar. */
export function cutlistCsv(model: FurnitureModel): string {
  const rows = [["Pieza", "Cantidad", "Largo (mm)", "Ancho (mm)", "Espesor (mm)", "Material", "Veta", "Canto largo 1", "Canto largo 2", "Canto corto 1", "Canto corto 2", "Notas"]];
  for (const p of model.panels) {
    // El mesón por metro no se pide en la tienda de tableros: va en su propia sección.
    if (isLinearPiece(p, model.materials)) continue;
    const mat = model.materials.find((m) => m.id === p.materialId);
    const yes = (b: boolean) => (b ? "X" : "");
    const notes = [p.notes ?? "", ...(p.cutouts ?? []).map((c) => `${cutoutText(c)}.`)].filter(Boolean).join(" ");
    rows.push([p.name, String(p.qty), String(p.height), String(p.width), String(p.thickness), mat?.name ?? p.materialId, p.grain === "none" ? "libre" : "a lo largo", yes(p.edgeBanding.left), yes(p.edgeBanding.right), yes(p.edgeBanding.top), yes(p.edgeBanding.bottom), notes]);
  }
  return rows.map((r) => r.map((c) => (/[",;\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(";")).join("\n") + "\n";
}

/** Sección de perfiles metálicos del documento: barras a comprar y cómo cortar cada una. */
function barsSection(model: FurnitureModel): string {
  if (!model.bars?.length) return "";
  const plan = planBars(model.bars);
  const totals = plan.totals.map((t) => `<li><strong>${t.bars}</strong> barra(s) de 6 m de ${escXml(t.profileName)} · ${String(t.meters).replace(".", ",")} m útiles · ${String(t.kg).replace(".", ",")} kg · sobra ${t.wastePct} %</li>`).join("");
  const rows = plan.stock.map((b, i) => `<tr><td class="n">${i + 1}</td><td>${escXml(plan.totals.find((t) => t.profileId === b.profileId)!.profileName)}</td><td>${b.cuts.map((c) => `${escXml(c.name)} <span class="muted">${c.length}</span>`).join(" · ")}</td><td class="n">${b.leftover}</td></tr>`).join("");
  return `<h2>Perfiles metálicos</h2><ul>${totals}</ul>
<table><thead><tr><th>Barra</th><th>Perfil</th><th>Cortes en orden (mm)</th><th>Sobrante (mm)</th></tr></thead><tbody>${rows}</tbody></table>
<p class="muted">Cortes rectos, disco de ${plan.kerf} mm. Peso total de acero: ${String(plan.totalKg).replace(".", ",")} kg.</p>
${plan.oversize.length ? `<p style="color:#8c1d18">Más largas que la barra comercial: ${escXml(plan.oversize.map((o) => o.name).join(", "))}.</p>` : ""}`;
}

const meters = (n: number) => `${String(n).replace(".", ",")} m`;
/** Sección del mesón por metro: lo que se pide en la tienda de piedra o de postformado, pieza por pieza con sus calados. */
function countertopSection(model: FurnitureModel): string {
  const runs = countertopRuns(model);
  if (!runs.length) return "";
  return `<h2>Mesón por metro</h2>${runs.map((r) => `<p><strong>${escXml(r.name)}</strong> · se piden ${meters(r.meters)} (cada tramo redondeado a 10 cm). Lo corta la tienda: lleva estas medidas${r.pieces.some((x) => x.cutouts.length) ? " y la plantilla de cada calado" : ""}.</p>
<ul>${r.pieces.map((x) => `<li>${escXml(x.name)}: ${x.length} x ${x.depth} mm${x.cutouts.length ? `. ${x.cutouts.map((c) => escXml(cutoutText(c))).join(". ")}` : ""}.</li>`).join("")}</ul>`).join("\n")}`;
}

/** Documento imprimible para llevar a la tienda: resumen de tableros, lista de piezas con cantos y plano de corte. */
export function cutSheetHtml(model: FurnitureModel, title: string, options: CutPlanOptions = {}): string {
  const plan = buildCutPlan(model, options);
  const csv = cutlistCsv(model);
  const rows = csv.trim().split("\n").map((r) => r.split(";"));
  const edgeMeters = model.panels.reduce((m, p) => m + ((Number(p.edgeBanding.left) + Number(p.edgeBanding.right)) * p.height + (Number(p.edgeBanding.top) + Number(p.edgeBanding.bottom)) * p.width) * p.qty, 0) / 1000;
  const table = `<table><thead><tr>${rows[0].map((h) => `<th>${escXml(h)}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map((r) => `<tr>${r.map((c, i) => `<td${i >= 1 && i <= 4 ? ' class="n"' : ""}>${escXml(c.replace(/^"|"$/g, ""))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const totals = plan.totals.map((t) => `<li><strong>${t.sheets}</strong> tablero(s) de ${escXml(t.materialName)} · ocupación ${t.usedPct} %</li>`).join("");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Despiece · ${escXml(title)}</title><style>
body{font:13px/1.4 Helvetica,Arial,sans-serif;color:#1b1f23;margin:24px;max-width:900px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #c9ced3;padding:4px 6px;text-align:left;font-size:12px}th{background:#f1f2f4}td.n{font-family:monospace;text-align:right}
.muted{color:#56606a}svg{max-width:100%;height:auto}a{color:#1e7f86}@media print{a.csv{display:none}h2{break-after:avoid}}
</style></head><body>
<h1>Despiece · ${escXml(title)}</h1>
<p class="muted">Medidas en milímetros, largo x ancho. El largo sigue la veta. Cantos marcados con X llevan tapacanto.</p>
<h2>Para comprar</h2><ul>${totals}${countertopRuns(model).map((r) => `<li><strong>${meters(r.meters)}</strong> de ${escXml(r.name)}, en ${r.pieces.length} pieza(s)</li>`).join("")}${edgeMeters > 0 ? `<li><strong>${Math.ceil(edgeMeters * 1.1)}</strong> m de tapacanto (incluye 10 % de reserva)</li>` : ""}</ul>
${plan.oversize.length ? `<p style="color:#8c1d18">Piezas que no caben en un tablero: ${escXml(plan.oversize.map((o) => o.name).join(", "))}.</p>` : ""}
${barsSection(model)}<h2>Lista de piezas de tablero</h2>${table}
<p><a class="csv" download="despiece.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(csv)}">Descargar la lista como CSV</a></p>
<h2>Plano de corte</h2>${cutPlanSvg(plan)}
${countertopSection(model)}
${roundingSection(model)}
</body></html>
`;
}
