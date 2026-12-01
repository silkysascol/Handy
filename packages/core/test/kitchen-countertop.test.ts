import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  addFixture, addRoom, assemblyHtml, housed, placeCabinet, updateItem, assemblyScene, buildAssemblyPlan, buildCutlist, buildCutPlan, buildKitchen, checkWorld, COUNTERTOPS, counterThickness, createPriceBook, createWorld, cutlistCsv, cutPlanSvg, cutSheetHtml,
  CUTOUT_LIMITS, defaultCutout, describeKitchen, exportGltf, generateCabinet, itemModel, itemTransform, KITCHEN, localToWorld, mergedModel, panelBox, pickJoints, planKitchen, PriceBookProvider, quoteWorld,
  runCommand, runPriceCommand, StaticCatalogProvider,
  type KitchenOptions, type PlacedItem, type Selection, type StaticCatalog, type WallSide, type World,
} from "../src/index.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog-ejemplo.json", import.meta.url), "utf8")) as StaticCatalog;
const providers = [new StaticCatalogProvider(catalog)];

/** Cuarto "Cocina" de 4000 x 3000 x 2400; con `points`, el lavaplatos a 1,2 m y el gas a 2,9 m del muro norte. `o` arma las opciones sobre el muro norte. */
function kitchen(opts: { width?: number; depth?: number; points?: boolean } = {}) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width: opts.width ?? 4000, depth: opts.depth ?? 3000, height: 2400 });
  const wall = (side: WallSide) => ({ kind: "wall", roomId: room.id, wall: side }) as Selection;
  if (opts.points !== false) {
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("north"), "punto de gas a 2,9 m de la izquierda");
  }
  const o = (extra: Partial<KitchenOptions> = {}): KitchenOptions => ({ roomId: room.id, wall: "north", ...extra });
  return { w, room, wall, o };
}
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
/** Las piezas del mesón de un mueble: id, largo, fondo, espesor, dónde arranca, su material y sus calados. */
const pieces = (i: PlacedItem) => itemModel(i).panels.filter((p) => /^countertop(-\d+)?$/.test(p.id)).map((p) => ({ id: p.id, length: p.height, depth: p.width, thickness: p.thickness, x: p.placement!.x, y: p.placement!.y, materialId: p.materialId, cutouts: p.cutouts ?? [] }));
/** Un calado en el mundo: de dónde a dónde va a lo largo del muro y a cuánto queda del muro. */
function onWall(w: World, i: PlacedItem, pieceId: string, k = 0) {
  const room = w.rooms.find((r) => r.id === i.roomId)!, p = itemModel(i).panels.find((x) => x.id === pieceId)!, c = p.cutouts![k];
  const box = panelBox(p)!;
  const hole = localToWorld({ min: [box.min[0] + c.x, box.min[1], box.max[2] - c.y - c.depth], max: [box.min[0] + c.x + c.width, box.max[1], box.max[2] - c.y] }, itemTransform(room, i));
  return [hole.min[0], hole.max[0], hole.min[2], hole.max[2]];
}
const SINK = { kind: "sink", y: 50, width: 760, depth: 440 } as const, COOK = { kind: "cooktop", y: 50, width: 560, depth: 490 } as const;

describe("mesón de granito: escenario de referencia", () => {
  it("cocina de 4 m con lavaplatos a 1,2 m y gas a 2,9 m: dos piezas unidas a 2100, sus calados y el cuerpo de 880", async () => {
    const mel = kitchen(), { w, wall } = kitchen();
    runCommand(mel.w, mel.wall("north"), "cocina");
    const r = runCommand(w, wall("north"), "cocina con mesón de granito");
    expect(r.ok, r.message).toBe(true);
    // La fila no cambia: los mismos muebles, en el mismo sitio, que con el mesón de melamina.
    const row = (x: World) => x.items.map((i) => [i.name, i.offset, i.elevation, i.params.width]);
    expect(row(w)).toEqual(row(mel.w));
    const carrier = named(w, "Bajo 1");
    // El lavaplatos (800 a 1600) y la estufa (2600 a 3200) llevan su calado centrado: 760 y 560 de ancho, a 20 de cada costado.
    // El mesón de 4000 no sale de una pieza de granito (3000 como mucho): la unión cabe de 1000 a 3000. Sobre un costado: 1600, 2100 o 2600.
    // En 1600 y 2600 quedaría a 20 de un calado; 2100, entre "Bajo 2" y la cajonera, deja piezas de 2100 y 1900.
    expect(carrier.params.countertop).toEqual({ span: 4000, material: "granito", cutouts: [{ ...SINK, x: 820 }, { ...COOK, x: 2620 }], joints: [2100] });
    expect(pieces(carrier)).toEqual([
      { id: "countertop", length: 2100, depth: 638, thickness: 20, x: 0, y: 880, materialId: "countertop-granito", cutouts: [{ ...SINK, x: 820, radius: 10 }] },
      { id: "countertop-2", length: 1900, depth: 638, thickness: 20, x: 2100, y: 880, materialId: "countertop-granito", cutouts: [{ ...COOK, x: 520, radius: 10 }] },
    ]);
    // En el muro: el del lavaplatos de 820 a 1580 a lo largo y de 148 a 588 desde el muro (el frente del mesón está a 638); el de la estufa de 2620 a 3180 y de 98 a 588.
    expect(onWall(w, carrier, "countertop")).toEqual([820, 1580, 148, 588]);
    expect(onWall(w, carrier, "countertop-2")).toEqual([2620, 3180, 98, 588]);
    // El cuerpo de los bajos baja lo que mide el granito: 900 - 20 = 880. El alto total sigue en 900.
    for (const i of w.items.filter((x) => x.elevation === 0)) {
      expect(counterThickness(i.params)).toBe(20);
      expect(itemModel(i).panels.find((p) => p.id === "side-left")!.height).toBe(880);
    }
    for (const i of w.items.filter((x) => x.elevation === 0 && x !== carrier)) expect(i.params.underCountertop).toEqual({ material: "granito" });
    // Los altos no cambian.
    expect(w.items.filter((i) => i.elevation > 0)).toEqual(mel.w.items.filter((i) => i.elevation > 0));
    // Lo que dice: el mesón en una frase, las piezas, los calados y que en piedra los corta la tienda.
    expect(describeKitchen(planKitchen(kitchen().w, kitchen().o({ countertop: { material: "granito" } })))).toEqual([
      "Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo(s) con mesón corrido y 5 alto(s).",
      "Bajos: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 500 · Cajonera de cocina 500 · Bajo estufa 600 · Bajo 3 800.",
      "Altos: Alto 1 650 · Alto 2 650 · Alto 3 650 · Alto 4 650 · Alto 5 800.",
      "Mesón de granito 20 mm: 4000 mm en total, en 2 piezas. Se compra por metro y lo corta la tienda.",
      "El mesón de granito va en 2 piezas, de 2100 y 1900 mm: la pieza más larga que se vende mide 3000. La unión va sobre el costado de un mueble.",
      "Calado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda de la pieza 1 del mesón. Antes de cortar, confírmalo con la plantilla del lavaplatos.",
      "Calado de la estufa: 560 x 490 mm, a 50 del frente y a 520 de la punta izquierda de la pieza 2 del mesón. Es para una estufa de empotrar: antes de cortar, confírmalo con su plantilla. Si es de piso, quita ese módulo y deja el espacio.",
      "En granito, los calados los corta la tienda: lleva la plantilla del lavaplatos y la de la estufa.",
      "Sobre la estufa dejé libre para la campana.",
    ]);
    // Ningún aviso nuevo.
    expect(checkWorld(w).map((i) => i.message)).toEqual(checkWorld(mel.w).map((i) => i.message));

    // Precio: el mesón sale de la melamina y entra por metro. 2100 y 1900 son un tramo de 4000: 4,0 m a 120 = 480.
    // Con melamina, el mesón no cabía en un tablero y los tableros se contaban por área: 7. Sin él, el plano de corte da 7 también.
    // Baja el tapacanto del mesón (99 a 94 m, 1,25), la silicona del calado (4,50: en piedra la pone el instalador) y los tornillos de la cubierta (un paquete, 1,80).
    const qm = await quoteWorld(mel.w, providers), qg = await quoteWorld(w, providers);
    const line = (q: typeof qm, cat: string) => q.lines.filter((l) => l.category === cat).map((l) => [l.description, l.qty, l.total]);
    expect(line(qg, "countertop")).toEqual([["Mesón de granito 20 mm", 4, 480]]);
    expect(line(qm, "countertop")).toEqual([]);
    expect([line(qm, "board"), line(qg, "board")]).toEqual([[["Melamina 18 mm Blanco", 7, 294], ["HDF 3 mm Blanco", 2, 24]], [["Melamina 18 mm Blanco", 7, 294], ["HDF 3 mm Blanco", 2, 24]]]);
    expect([line(qm, "edgeband"), line(qg, "edgeband")]).toEqual([[["Tapacanto PVC 19 x 0,45 mm Blanco", 99, 24.75]], [["Tapacanto PVC 19 x 0,45 mm Blanco", 94, 23.5]]]);
    expect([line(qm, "sealant"), line(qg, "sealant")]).toEqual([[["Silicona sanitaria para el calado del lavaplatos (tubo)", 1, 4.5]], []]);
    expect([qm.subtotal, qg.subtotal]).toEqual([558.95, 1031.4]);
    expect(Number((qg.subtotal - qm.subtotal).toFixed(2))).toBe(472.45);
  });

  it("el despiece de melamina no lleva el mesón; el de granito va aparte, con sus piezas, sus calados y los metros", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con mesón de granito");
    const model = mergedModel(w), cut = buildCutlist(model);
    expect(cut.rows.some((r) => /Mesón/.test(r.name))).toBe(false);
    expect(cut.materials.map((m) => m.materialId)).toEqual(["melamine-18-white", "hdf-3-white"]);
    expect(cut.countertops).toEqual([{
      materialId: "countertop-granito", name: "Mesón de granito 20 mm", thickness: 20, finish: "Granito", meters: 4,
      pieces: [
        { panelId: "bajo-1/countertop", name: "Bajo 1 · Mesón corrido · pieza 1 de 2", length: 2100, depth: 638, cutouts: [{ ...SINK, x: 820, radius: 10 }] },
        { panelId: "bajo-1/countertop-2", name: "Bajo 1 · Mesón corrido · pieza 2 de 2", length: 1900, depth: 638, cutouts: [{ ...COOK, x: 520, radius: 10 }] },
      ],
    }]);
    // Ni en el plano de corte, ni en el CSV para la tienda de tableros.
    const plan = buildCutPlan(model);
    expect(plan.sheets.flatMap((s) => s.pieces).some((p) => /Mesón/.test(p.name))).toBe(false);
    expect(plan.oversize).toEqual([]);
    expect(cutlistCsv(model)).not.toMatch(/Mesón/);
    const html = cutSheetHtml(model, "Casa");
    expect(html).toContain("<h2>Mesón por metro</h2>");
    expect(html).toContain("<li><strong>4 m</strong> de Mesón de granito 20 mm, en 2 pieza(s)</li>");
    expect(html).toContain("Bajo 1 · Mesón corrido · pieza 1 de 2: 2100 x 638 mm. Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda.");
  });

  it("manual: los calados y el mesón los pone la tienda, en una línea; sin tornillos de cubierta", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con mesón de granito");
    const model = itemModel(named(w, "Bajo 1"));
    expect(model.hardware.some((h) => h.id === "countertop-screw" || h.id === "sink-silicone")).toBe(false);
    const plan = buildAssemblyPlan(model, "normal");
    const titles = plan.steps.map((s) => s.title);
    expect(titles).toContain("Los calados los corta la tienda");
    expect(titles).toContain("El mesón lo pone la tienda");
    expect(titles.indexOf("Los calados los corta la tienda")).toBeLessThan(titles.indexOf("El mesón lo pone la tienda"));
    expect(plan.steps.find((s) => s.title === "Los calados los corta la tienda")!.text).toBe("En granito, los calados del lavaplatos y de la estufa los corta la tienda con la plantilla: este paso no aplica en casa.");
    expect(plan.steps.find((s) => s.title === "El mesón lo pone la tienda")!.text).toBe("El mesón de granito lo pone el instalador de la tienda, sobre silicona y sin tornillos.");
    expect(plan.steps.find((s) => s.title === "El mesón lo pone la tienda")!.partIds).toEqual(["countertop", "countertop-2"]);
    for (const level of ["guided", "normal", "expert"] as const) {
      const p = buildAssemblyPlan(model, level);
      p.steps.forEach((_, k) => assemblyScene(model, p, k));
    }
    expect(assemblyHtml(model, "Bajo 1")).toContain("Los calados los corta la tienda");
  });
});

describe("calados en el mesón de melamina", () => {
  it("se dibujan siempre que hay lavaplatos o estufa de empotrar, en el mismo mesón", () => {
    const { w, wall } = kitchen();
    const r = runCommand(w, wall("north"), "cocina");
    const carrier = named(w, "Bajo 1");
    expect(carrier.params.countertop).toEqual({ span: 4000, cutouts: [{ ...SINK, x: 820 }, { ...COOK, x: 2620 }] });
    expect(pieces(carrier)).toEqual([{ id: "countertop", length: 4000, depth: 638, thickness: 18, x: 0, y: 882, materialId: "melamine-18-white", cutouts: [{ ...SINK, x: 820, radius: 10 }, { ...COOK, x: 2620, radius: 10 }] }]);
    // Las notas de hoy se cambian por la medida y el sitio de cada calado.
    expect(r.message).toContain("Calado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda del mesón. Antes de cortar, confírmalo con la plantilla del lavaplatos.");
    expect(r.message).not.toMatch(/se marca con la plantilla del fabricante|si es de empotrar;/);
    // El despiece lo dice en la pieza, y el plano dibuja el contorno de cada hueco dentro de ella.
    const model = itemModel(carrier), cut = buildCutlist(model);
    expect(cut.rows.find((x) => x.name === "Mesón corrido")!.cutouts).toEqual([{ ...SINK, x: 820, radius: 10 }, { ...COOK, x: 2620, radius: 10 }]);
    expect(cutlistCsv(model)).toContain("Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda. Calado de la estufa 560 x 490, a 50 del frente y a 2620 de la izquierda.");
    // Un mesón que sí cabe en un tablero: los huecos dentro de la pieza, girada o no.
    const small = generateCabinet({ width: 1200, height: 900, depth: 600, doors: 2, countertop: { span: 1600, cutouts: [{ kind: "sink", x: 400, width: 700, depth: 440 }] } });
    const plan = buildCutPlan(small), placed = plan.sheets.flatMap((s) => s.pieces).find((p) => p.panelId === "countertop")!;
    expect(placed.holes).toHaveLength(1);
    const h = placed.holes![0];
    expect([h.w * h.h, h.r]).toEqual([700 * 440, 10]);
    expect(h.x >= placed.x && h.x + h.w <= placed.x + placed.w && h.y >= placed.y && h.y + h.h <= placed.y + placed.h).toBe(true);
    // A 50 del canto del frente: el frente queda a la derecha sin girar, arriba girada.
    expect(placed.rotated ? placed.y + placed.h - (h.y + h.h) : placed.x + placed.w - (h.x + h.w)).toBe(50);
    expect(cutPlanSvg(plan)).toContain('class="hole"');
  });

  it("manual: corta el calado antes de fijar el mesón, con sus herramientas, y sella el del lavaplatos con silicona", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina");
    const model = itemModel(named(w, "Bajo 1"));
    expect(model.hardware.find((h) => h.id === "sink-silicone")).toEqual({ id: "sink-silicone", name: "Silicona sanitaria para el calado del lavaplatos (tubo)", qty: 1, category: "sealant" });
    const plan = buildAssemblyPlan(model, "guided");
    const k = plan.steps.findIndex((s) => s.title === "Corta los calados del lavaplatos y de la estufa"), fix = plan.steps.findIndex((s) => s.title === "Fija la cubierta");
    expect(k).toBeGreaterThan(0);
    expect(k).toBeLessThan(fix);
    const step = plan.steps[k];
    expect(step.tools).toEqual(["lápiz", "escuadra", "cinta de enmascarar", "taladro con broca de 10 mm", "caladora con hoja para melamina"]);
    expect(step.hardware).toEqual([{ name: "Silicona sanitaria para el calado del lavaplatos (tubo)", qty: 1 }]);
    expect(step.actions).toEqual([
      "Calado del lavaplatos en el mesón corrido (A): 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda.",
      "Calado de la estufa en el mesón corrido (A): 560 x 490 mm, a 50 del frente y a 2620 de la punta izquierda.",
      "Si el lavaplatos o la estufa trae plantilla, márcalo con ella. Si no, marca con estas medidas, con lápiz y escuadra, por la cara de arriba.",
      "Pega cinta de enmascarar sobre la línea: así la melamina no se astilla.",
      "Con la broca de 10, abre un agujero en cada esquina, por dentro de la línea.",
      "Mete la hoja de la caladora en un agujero y corta por la línea hasta el siguiente. Sostén el recorte por debajo para que no se parta al final.",
      "Sella con silicona todo el canto del corte del lavaplatos: si le entra agua, el tablero se hincha.",
    ].map((x) => x.replace("(A)", `(${plan.parts.find((p) => p.id === "countertop")!.letter})`)));
    // Lo que no se asignó a otro paso no se pierde: todos los herrajes salen en algún paso.
    const all = plan.steps.flatMap((s) => s.hardware).reduce((n, x) => n + x.qty, 0);
    expect(all).toBe(model.hardware.reduce((n, x) => n + x.qty, 0));
  });

  it("estufa sin gas sobre el Bajo horno: lleva el calado; con gas, el del horno no", () => {
    const hob = kitchen({ points: false });
    runCommand(hob.w, hob.wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    const plan = planKitchen(hob.w, hob.o({ appliances: [{ type: "oven" }] }));
    runCommand(hob.w, hob.wall("north"), "cocina con horno");
    expect(named(hob.w, "Bajo horno")).toMatchObject({ offset: 2200, params: { width: 600 } });
    expect(named(hob.w, "Bajo 1").params.countertop!.cutouts).toEqual([{ ...SINK, x: 820 }, { ...COOK, x: 2220 }]);
    // Sin "si es de piso": ahí no va una estufa de piso.
    expect(plan.notes.find((n) => n.startsWith("Calado de la estufa"))).toBe("Calado de la estufa: 560 x 490 mm, a 50 del frente y a 2220 de la punta izquierda del mesón. Es para una estufa de empotrar: antes de cortar, confírmalo con su plantilla.");
    // Con gas, el horno va junto al módulo de la estufa: el calado es el de la estufa, no el del horno.
    const gas = kitchen();
    const r = runCommand(gas.w, gas.wall("north"), "cocina con horno");
    expect(named(gas.w, "Bajo horno").offset).toBe(3200);
    expect(named(gas.w, "Bajo 1").params.countertop!.cutouts).toEqual([{ ...SINK, x: 820 }, { ...COOK, x: 2620 }]);
    expect(r.message).toContain("Calado de la estufa: 560 x 490 mm, a 50 del frente y a 2620 de la punta izquierda del mesón. Es para una estufa de empotrar: antes de cortar, confírmalo con su plantilla. Si es de piso, quita ese módulo y deja el espacio.");
  });

  it("estufa de piso: no hay mesón ahí ni calado", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con estufa de piso");
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 2600, cutouts: [{ ...SINK, x: 820 }] });
    expect(named(w, "Bajo 3").params.countertop).toEqual({ span: 800 });
    expect(w.items.flatMap((i) => i.params.countertop?.cutouts ?? []).filter((c) => c.kind === "cooktop")).toEqual([]);
  });

  it("junto a la punta del mesón, el de costumbre se angosta para quedar a 50 de ella, y lo dice", () => {
    const { w, wall } = kitchen({ points: false });
    // Desagüe a 400: el módulo del lavaplatos va de 0 a 800, en la punta del mesón.
    runCommand(w, wall("north"), "punto de lavaplatos a 40 cm de la izquierda");
    const r = runCommand(w, wall("north"), "cocina");
    expect(named(w, "Bajo lavaplatos").offset).toBe(0);
    expect(named(w, "Bajo lavaplatos").params.countertop).toEqual({ span: 4000, cutouts: [{ ...SINK, x: 50, width: 730 }] });
    expect(r.message).toContain("Calado del lavaplatos: 730 x 440 mm, a 50 del frente y a 50 de la punta izquierda del mesón. Es más angosto que los 760 de costumbre, porque Bajo lavaplatos queda junto a la punta del mesón: revisa que tu lavaplatos quepa.");
    // Pedido de 76 x 44 ahí no cabe: error con sus números, y no queda nada.
    const twin = kitchen({ points: false });
    runCommand(twin.w, twin.wall("north"), "punto de lavaplatos a 40 cm de la izquierda");
    const before = JSON.stringify(twin.w);
    const bad = runCommand(twin.w, twin.wall("north"), "cocina con calado del lavaplatos de 76 x 44");
    expect(bad).toMatchObject({ ok: false, message: "Calado del lavaplatos de 760 x 440: no cabe. Bajo lavaplatos queda en la punta del mesón y el calado va a 50 o más de ella: ahí caben 732 mm de ancho." });
    expect(JSON.stringify(twin.w)).toBe(before);
    expect(runCommand(twin.w, twin.wall("north"), "cocina con calado del lavaplatos de 70 x 44").ok).toBe(true);
    expect(named(twin.w, "Bajo lavaplatos").params.countertop!.cutouts).toEqual([{ ...SINK, x: 50, width: 700 }]);
  });

  it("lavaplatos en un módulo angosto: el ancho del módulo menos 20 a cada lado, nunca menos de 360", () => {
    expect([800, 600, 500, 400, 380].map((w) => defaultCutout("sink", w))).toEqual([{ width: 760, depth: 440 }, { width: 560, depth: 440 }, { width: 460, depth: 440 }, { width: 360, depth: 440 }, { width: 340, depth: 440 }]);
    expect([600, 500].map((w) => defaultCutout("cooktop", w))).toEqual([{ width: 560, depth: 490 }, { width: 460, depth: 490 }]);
    // En la cocina, con un módulo de lavaplatos de 600 (en medio del mesón): 560 centrado.
    const real = KITCHEN.sinkWidth;
    (KITCHEN as { sinkWidth: number }).sinkWidth = 600;
    try {
      const { w, wall } = kitchen();
      runCommand(w, wall("north"), "cocina");
      const sink = named(w, "Bajo lavaplatos");
      expect(sink.params.width).toBe(600);
      const carrier = w.items.find((i) => i.params.countertop)!;
      expect(carrier.params.countertop!.cutouts![0]).toEqual({ ...SINK, x: sink.offset - carrier.offset + 20, width: 560 });
    } finally { (KITCHEN as { sinkWidth: number }).sinkWidth = real; }
    // Un mueble suelto con cubierta: el calado queda además a 50 de las puntas de la cubierta, que son sus costados.
    const one = (w: number) => generateCabinet({ width: w, height: 900, depth: 600, doors: 2, countertop: { cutouts: [{ kind: "sink" }] } }).panels.find((p) => p.id === "countertop")!.cutouts;
    expect(one(800)).toEqual([{ ...SINK, x: 50, width: 700, radius: 10 }]);
    expect(one(600)).toEqual([{ ...SINK, x: 50, width: 500, radius: 10 }]);
    expect(() => one(400)).toThrow("Calado del lavaplatos: no cabe. Sobre este mueble caben 300 mm de ancho y pide 360 o más.");
    // En medio de un mesón corrido, el de 600 lleva sus 560.
    const mid = generateCabinet({ width: 600, height: 900, depth: 600, doors: 2, countertop: { span: 1400, lead: 100, cutouts: [{ kind: "sink" }] } });
    expect(mid.panels.find((p) => p.id === "countertop")!.cutouts).toEqual([{ ...SINK, x: 120, width: 560, radius: 10 }]);
  });

  it("calado pedido: de esas medidas; si no cabe, error con los números; fuera de rango, error; nada a medias", () => {
    const { w, o } = kitchen();
    const { plan } = buildKitchen(w, o({ cutouts: { sink: { width: 700, depth: 450 }, cooktop: { width: 540, depth: 480 } } }));
    expect(plan.modules[0].params.countertop!.cutouts).toEqual([{ kind: "sink", x: 850, y: 50, width: 700, depth: 450 }, { kind: "cooktop", x: 2630, y: 50, width: 540, depth: 480 }]);
    const fresh = () => kitchen();
    const err = (opts: Partial<KitchenOptions>) => { const k = fresh(), before = JSON.stringify(k.w); let m = ""; try { buildKitchen(k.w, k.o(opts)); } catch (e) { m = (e as Error).message; } expect(JSON.stringify(k.w)).toBe(before); return m; };
    expect(err({ cutouts: { sink: { width: 780, depth: 480 } } })).toBe("Calado del lavaplatos de 780 x 480: no cabe entre los costados de su mueble. Bajo lavaplatos mide 800 y entre sus costados quedan 764 mm: el calado puede medir hasta 764 de ancho.");
    expect(err({ cutouts: { cooktop: { width: 580, depth: 500 } } })).toBe("Calado de la estufa de 580 x 500: no cabe entre los costados de su mueble. Bajo estufa mide 600 y entre sus costados quedan 564 mm: el calado puede medir hasta 564 de ancho.");
    // De fondo: el mesón mide 638; a 50 del frente y 50 del fondo, hasta 538.
    expect(err({ cutouts: { sink: { width: 700, depth: 540 } } })).toBe("Calado del lavaplatos de 700 x 540: no cabe de fondo. El mesón mide 638 y el calado va a 50 del frente y a 50 o más del canto de atrás: puede medir hasta 538.");
    expect(err({ cutouts: { sink: { width: 1200, depth: 440 } } })).toBe("Calado del lavaplatos: el ancho va de 300 a 1000 mm; pediste 1200.");
    expect(err({ cutouts: { sink: { width: 700, depth: 200 } } })).toBe("Calado del lavaplatos: el fondo va de 300 a 550 mm; pediste 200.");
    expect(err({ cutouts: { cooktop: { width: 300, depth: 490 } } })).toBe("Calado de la estufa: el ancho va de 400 a 900 mm; pediste 300.");
    expect(err({ countertop: { material: "marmol" as never } })).toBe('El mesón puede ser de melamina, postformado, granito o cuarzo. Pediste "marmol".');
    expect(CUTOUT_LIMITS).toEqual({ sink: { width: [300, 1000], depth: [300, 550] }, cooktop: { width: [400, 900], depth: [400, 550] } });
  });

  it("el generador valida los calados: dentro de la pieza, a 50 de los bordes, entre los costados, sin montarse ni cruzar una unión", () => {
    const base = { width: 800, height: 900, depth: 600, doors: 2 };
    const make = (countertop: object) => () => generateCabinet({ ...base, countertop });
    expect(make({ span: 2000, cutouts: [{ kind: "sink", x: 10, width: 700, depth: 440 }] })).toThrow("Calado del lavaplatos de 700 x 440: queda a menos de 50 mm de una punta del mesón. El mesón mide 2000.");
    expect(make({ span: 2000, cutouts: [{ kind: "sink", x: 60, width: 760, depth: 440 }] })).toThrow("Calado del lavaplatos de 760 x 440: no cabe entre los costados del mueble. Mide 800 y entre sus costados quedan 764 mm.");
    expect(make({ span: 2000, cutouts: [{ kind: "sink", x: 100, width: 600, depth: 540 }] })).toThrow("no cabe de fondo");
    expect(make({ span: 2500, cutouts: [{ kind: "sink", x: 900, width: 400, depth: 440 }, { kind: "cooktop", x: 1100, width: 560, depth: 490 }] })).toThrow("Calado del lavaplatos y calado de la estufa se montan uno sobre otro.");
    expect(make({ span: 4000, material: "granito", joints: [1000], cutouts: [{ kind: "cooktop", x: 900, width: 560, depth: 490 }] })).toThrow("Calado de la estufa: queda sobre la unión de dos piezas del mesón.");
    expect(make({ span: 4000, material: "granito", joints: [1000], cutouts: [{ kind: "cooktop", x: 1020, width: 560, depth: 490 }] })).toThrow("Calado de la estufa: queda a menos de 50 mm de la unión de dos piezas del mesón.");
    expect(make({ span: 4000, material: "granito", joints: [500] })).toThrow("El mesón de granito sale en piezas de hasta 3000 mm y una mediría 3500.");
    // Sin uniones pedidas, el mesón por metro largo se parte en piezas parejas, lejos de los calados.
    const auto = generateCabinet({ ...base, countertop: { span: 4000, material: "cuarzo", cutouts: [{ kind: "sink", x: 1900, width: 400, depth: 440 }] } });
    expect(auto.panels.filter((p) => p.id.startsWith("countertop")).map((p) => [p.height, p.placement!.x])).toEqual([[1850, 0], [2150, 1850]]);
    expect(pickJoints(4000, 3000, [800, 1600, 2100, 2600, 3200], [[820, 1580], [2620, 3180]])).toEqual([2100]);
    expect(pickJoints(2000, 3000, [], [])).toEqual([]);
    // Un mesón por metro más hondo que lo que vende la tienda.
    expect(() => generateCabinet({ width: 800, height: 900, depth: 700, doors: 2, countertop: { material: "granito" } })).toThrow("La cubierta de granito llega hasta 650 mm de fondo y esta pide 738.");
    // "Cubierta" es femenino: postformada, y "esta".
    expect(() => generateCabinet({ width: 800, height: 900, depth: 622, doors: 2, countertop: { material: "postformado" } })).toThrow("La cubierta postformada llega hasta 650 mm de fondo y esta pide 660.");
  });
});

describe("mesón por metro: los otros materiales y los otros casos", () => {
  it("postformado de 28: el cuerpo de 872, el lavavajillas de 850 sigue debajo, y los calados se cortan en casa", async () => {
    const { w, wall } = kitchen();
    const r = runCommand(w, wall("north"), "cocina con lavavajillas y mesón postformado");
    expect(r.ok, r.message).toBe(true);
    for (const i of w.items.filter((x) => x.kind === "cabinet" && x.elevation === 0)) expect(itemModel(i).panels.find((p) => p.id === "side-left")!.height).toBe(872);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000, material: "postformado", cutouts: [{ ...SINK, x: 820 }, { ...COOK, x: 2620 }], joints: [2200] });
    expect(pieces(named(w, "Bajo 1")).map((p) => [p.length, p.thickness, p.y])).toEqual([[2200, 28, 872], [1800, 28, 872]]);
    expect(r.message).toContain("Mesón postformado 28 mm: 4000 mm en total, en 2 piezas. Se compra por metro y lo corta la tienda.");
    expect(r.message).toContain("En postformado, los calados se cortan en casa, como en melamina.");
    // Lleva sus tornillos y la silicona, y el manual corta el calado en casa.
    const model = itemModel(named(w, "Bajo 1"));
    expect(model.hardware.map((h) => h.id)).toEqual(expect.arrayContaining(["countertop-screw", "sink-silicone"]));
    expect(buildAssemblyPlan(model).steps.map((s) => s.title)).toEqual(expect.arrayContaining(["Corta los calados del lavaplatos y de la estufa", "Fija la cubierta"]));
    const q = await quoteWorld(w, providers);
    expect(q.lines.filter((l) => l.category === "countertop").map((l) => [l.description, l.qty, l.total])).toEqual([["Mesón postformado 28 mm", 4, 152]]);
  });

  it("cuarzo con isla: la isla lleva el mismo material, sin calados, y entra en la misma línea por metro", async () => {
    const { w, wall } = kitchen({ depth: 4000 });
    const r = runCommand(w, wall("north"), "cocina con nevera, isla y mesón de cuarzo");
    expect(r.ok, r.message).toBe(true);
    const top = named(w, "Isla · cajonera");
    expect(top.params.countertop).toEqual({ span: 2190, material: "cuarzo" });
    expect(pieces(top)).toEqual([{ id: "countertop", length: 2190, depth: 638, thickness: 20, x: 0, y: 880, materialId: "countertop-cuarzo", cutouts: [] }]);
    for (const i of w.items.filter((x) => x.name.startsWith("Isla") && x !== top)) expect(i.params.underCountertop).toEqual({ material: "cuarzo" });
    // La fila (3125, en dos piezas) y la isla (2190): 3,2 + 2,2 = 5,4 m.
    expect(r.message).toContain("Mesón de cuarzo 20 mm: 5315 mm en total, en 3 piezas. Se compra por metro y lo corta la tienda.");
    const q = await quoteWorld(w, providers);
    expect(q.lines.filter((l) => l.category === "countertop").map((l) => [l.description, l.qty, l.total])).toEqual([["Mesón de cuarzo 20 mm", 5.4, 999]]);
    // La isla no dice que su mesón no sale de un tablero: no es de tablero.
    expect(r.message).not.toMatch(/Isla: su mesón mide/);
  });

  it("cocina en L de granito: cada calado en su brazo, cada brazo con sus piezas y la unión de la esquina", () => {
    const { w, wall } = kitchen({ points: false });
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("east"), "punto de gas a 1,5 m de la izquierda");
    const r = runCommand(w, wall("north"), "cocina en L con mesón de granito");
    expect(r.ok, r.message).toBe(true);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000, material: "granito", cutouts: [{ ...SINK, x: 820 }], joints: [2300] });
    // En el este, el mesón arranca 12 antes del primer mueble, hasta el canto del mesón del norte: el de la estufa queda a 582 de esa punta.
    const turn = named(w, "Cajonera de cocina");
    expect(turn).toMatchObject({ wall: "east", offset: 650 });
    expect(turn.params.countertop).toEqual({ span: 2350, material: "granito", lead: 12, cutouts: [{ ...COOK, x: 570 }] });
    expect(pieces(turn)).toEqual([{ id: "countertop", length: 2362, depth: 638, thickness: 20, x: -12, y: 880, materialId: "countertop-granito", cutouts: [{ ...COOK, x: 582, radius: 10 }] }]);
    expect(r.message).toContain("Mesón de granito 20 mm: 6362 mm en total, en 3 piezas.");
    // Cada muro dice en cuántas piezas va su mesón: la nota de la esquina no las cuenta, y en piedra la unión la hace el instalador, sin herraje.
    expect(r.message).toContain("Mesón: el de cada muro se une a tope con el del otro en la esquina. Esa unión la hace el instalador de la tienda.");
    expect(r.message).not.toMatch(/dos piezas, una por muro|herraje|Si lo haces en piedra/);
    expect(r.message).toContain("Muro este: Calado de la estufa: 560 x 490 mm, a 50 del frente y a 582 de la punta izquierda del mesón.");
    expect(r.message).toContain("Muro norte: Calado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda de la pieza 1 del mesón.");
  });

  it("un tramo que pasa del largo máximo: piezas parejas, sin unión sobre un calado; la unión se corre si hace falta", () => {
    const { w, wall } = kitchen({ width: 7000, points: false });
    runCommand(w, wall("north"), "punto de lavaplatos a 2 m de la izquierda");
    runCommand(w, wall("north"), "punto de gas a 5 m de la izquierda");
    const r = runCommand(w, wall("north"), "cocina de 7 m con mesón de granito");
    const c = named(w, "Bajo 1").params.countertop!;
    // Tres piezas: la primera unión no cabe sobre un costado (en 1600 y 2400 queda a 20 del lavaplatos): se corre a 50 de él, a 2430.
    expect(c.joints).toEqual([2430, 4667]);
    expect(pieces(named(w, "Bajo 1")).map((p) => [p.length, p.x, p.cutouts.map((k) => k.x)])).toEqual([[2430, 0, [1620]], [2237, 2430, []], [2333, 4667, [53]]]);
    expect(r.message).toContain("El mesón de granito va en 3 piezas, de 2430, 2237 y 2333 mm: la pieza más larga que se vende mide 3000.");
    expect(r.message).toContain("Mesón de granito 20 mm: 7000 mm en total, en 3 piezas.");
    // Si ni corriendo la unión hay sitio, el calado que estorba no se dibuja y lo dice. 5615 en cuarzo: la unión va de 2615 a 3000,
    // y ahí está el Bajo horno (2395 a 2995), la zona de cocción: su calado ocupa de 2415 a 2975, y con sus 50 de margen tapa todo ese rango.
    const tight = kitchen({ width: 6000, points: false });
    addFixture(tight.w, tight.room.id, "lavaplatos", "north", 1395);
    const plan = planKitchen(tight.w, tight.o({ length: 5615, appliances: [{ type: "oven" }], countertop: { material: "cuarzo" } }));
    expect(plan.modules.find((m) => m.name === "Bajo horno")).toMatchObject({ offset: 2395, params: { width: 600 } });
    expect(plan.modules[0].params.countertop).toEqual({ span: 5615, material: "cuarzo", cutouts: [{ ...SINK, x: 1015 }], joints: [2995] });
    expect(plan.notes).toContain("Calado de la estufa: no lo dibujé. El mesón de cuarzo sale en piezas de hasta 3000 mm y la unión caería sobre él. Márcalo con la plantilla.");
    expect(plan.notes).toContain("El mesón de cuarzo va en 2 piezas, de 2995 y 2620 mm: la pieza más larga que se vende mide 3000. La unión va sobre el costado de un mueble.");
  });

  it("mueble suelto: \"mesón de granito\" cambia su cubierta, y \"mesón de melamina\" la regresa", () => {
    const w = createWorld("Casa");
    const room = addRoom(w, { name: "Cocina", width: 4000, depth: 3000, height: 2400 });
    runCommand(w, { kind: "wall", roomId: room.id, wall: "south" }, "gabinete de 80 x 90 x 60 con 2 puertas y cubierta");
    const it_ = w.items[0], sel = { kind: "item", itemId: it_.id } as Selection, before = JSON.stringify(it_.params);
    const r = runCommand(w, sel, "mesón de granito");
    expect(r).toMatchObject({ ok: true, message: "Gabinete: cubierta de granito, de 20 mm. El cuerpo queda de 880 mm y el alto total sigue en 900. Se compra por metro y la corta la tienda." });
    expect(it_.params.countertop).toEqual({ material: "granito" });
    expect(pieces(it_)).toEqual([{ id: "countertop", length: 800, depth: 638, thickness: 20, x: 0, y: 880, materialId: "countertop-granito", cutouts: [] }]);
    expect(runCommand(w, sel, "cubierta de cuarzo").message).toBe("Gabinete: cubierta de cuarzo, de 20 mm. El cuerpo queda de 880 mm y el alto total sigue en 900. Se compra por metro y la corta la tienda.");
    expect(runCommand(w, sel, "mesón de melamina").message).toBe("Gabinete: cubierta de melamina, del mismo tablero. El cuerpo queda de 882 mm y el alto total sigue en 900.");
    expect(JSON.stringify(it_.params)).toBe(before);
    // Sin cubierta, "cubierta de granito" se la pone de granito.
    runCommand(w, { kind: "wall", roomId: room.id, wall: "west" }, "gabinete de 60 x 90 x 50 con 1 puerta");
    const bare = w.items[1];
    expect(runCommand(w, { kind: "item", itemId: bare.id }, "ponle cubierta de granito").message).toBe("Gabinete: cubierta de granito, de 20 mm, que vuela 20 mm al frente. Se compra por metro y la corta la tienda. La altura total sigue en 900 mm.");
    expect(bare.params.countertop).toEqual({ material: "granito" });
  });

  it("en una cocina, el material cambia en todos los muebles de ese mesón, y vuelve igual", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina");
    const before = JSON.stringify(w.items);
    const sel = { kind: "item", itemId: named(w, "Cajonera de cocina").id } as Selection;
    const r = runCommand(w, sel, "mesón de granito");
    expect(r.message).toBe("Bajo 1 y los 5 muebles que comparten su mesón: mesón de granito, de 20 mm, en 2 piezas. Los cuerpos quedan de 880 mm y el alto total sigue en 900. Se compra por metro y lo corta la tienda.");
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000, cutouts: [{ ...SINK, x: 820 }, { ...COOK, x: 2620 }], material: "granito", joints: [2100] });
    for (const n of ["Bajo lavaplatos", "Bajo 2", "Cajonera de cocina", "Bajo estufa", "Bajo 3"]) expect(named(w, n).params.underCountertop).toEqual({ material: "granito" });
    // Lo mismo que pedir la cocina de granito.
    const twin = kitchen();
    runCommand(twin.w, twin.wall("north"), "cocina con mesón de granito");
    expect(pieces(named(w, "Bajo 1"))).toEqual(pieces(named(twin.w, "Bajo 1")));
    expect(runCommand(w, sel, "mesón de melamina").message).toBe("Bajo 1 y los 5 muebles que comparten su mesón: mesón de melamina, del mismo tablero. Los cuerpos quedan de 882 mm y el alto total sigue en 900.");
    expect(JSON.stringify(w.items)).toBe(before);
    // Un alto no tiene mesón: la frase sigue lo de hoy (le pondría cubierta), y uno con mesón de otro tramo no se toca.
    expect(named(w, "Alto 1").params.countertop).toBeUndefined();
  });

  it("cambiar las medidas del mueble que lleva el mesón: el calado que ya no cabe se quita, el resto queda, y la respuesta lo dice", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina");
    const sel = { kind: "item", itemId: named(w, "Bajo 1").id } as Selection;
    // Más ancho, el mesón de Bajo 1 llega a 900: el calado del lavaplatos (820 a 1580) quedaría sobre su costado. El de la estufa sigue.
    expect(runCommand(w, sel, "ensancha 10 cm").message).toBe("Bajo 1: ancho 900 mm (antes 800). Quité el calado del lavaplatos: ya no cabe en el mesón.");
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000, cutouts: [{ ...COOK, x: 2620 }] });
    // Con 45 de fondo, el mesón mide 488: ningún calado cabe.
    expect(runCommand(w, sel, "fondo 45 cm").message).toBe("Bajo 1: fondo 450 mm. Quité el calado de la estufa: ya no cabe en el mesón.");
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000 });
    // Los dos a la vez, en granito; sin calados que quitar, la respuesta es la de siempre.
    const stone = kitchen();
    runCommand(stone.w, stone.wall("north"), "cocina con mesón de granito");
    const top = { kind: "item", itemId: named(stone.w, "Bajo 1").id } as Selection;
    expect(runCommand(stone.w, top, "fondo 45 cm").message).toBe("Bajo 1: fondo 450 mm. Quité los calados del lavaplatos y de la estufa: ya no caben en el mesón.");
    expect(named(stone.w, "Bajo 1").params.countertop!.cutouts).toBeUndefined();
    expect(runCommand(stone.w, top, "fondo 60 cm").message).toBe("Bajo 1: fondo 600 mm.");
  });

  it("precio editado de un material: \"precio meson de granito 450.000 el metro\"", async () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con mesón de granito");
    const book = createPriceBook("COP");
    const q0 = await quoteWorld(w, providers);
    const res = runPriceCommand(book, q0.lines, "precio meson de granito 450.000 el metro", "2026-11-30");
    expect(res.ok, res.message).toBe(true);
    expect(res.entry).toMatchObject({ category: "countertop", price: 450000, unit: "meter", attributes: { thickness: 20, finish: "Granito" } });
    const q = await quoteWorld(w, [new PriceBookProvider(book)]);
    expect(q.lines.find((l) => l.category === "countertop")).toMatchObject({ description: "Mesón de granito 20 mm", qty: 4, unitPrice: 450000, total: 1800000, missing: false });
    // El de cuarzo no lo toma: es otro material.
    const quartz = kitchen();
    runCommand(quartz.w, quartz.wall("north"), "cocina con mesón de cuarzo");
    expect((await quoteWorld(quartz.w, [new PriceBookProvider(book)])).lines.find((l) => l.category === "countertop")).toMatchObject({ missing: true });
    // Los tres materiales están en el catálogo de ejemplo, por metro, con su espesor y fondo máximo.
    expect(catalog.items.filter((i) => i.category === "countertop").map((i) => [i.name, i.unit, i.attributes!.thickness, i.attributes!.maxDepth, i.attributes!.maxLength])).toEqual([
      ["Mesón postformado 28 mm (metro)", "meter", 28, 650, 3050], ["Mesón de granito 20 mm (metro)", "meter", 20, 650, 3000], ["Mesón de cuarzo 20 mm (metro)", "meter", 20, 650, 3000],
    ]);
    expect(Object.fromEntries(Object.entries(COUNTERTOPS).map(([k, v]) => [k, [v.thickness, v.maxDepth, v.maxLength]]))).toEqual({ postformado: [28, 650, 3050], granito: [20, 650, 3000], cuarzo: [20, 650, 3000] });
  });

  it("atomicidad: un calado que no cabe en la L no deja nada; planKitchen no toca el mundo", () => {
    const { w, wall, o } = kitchen({ points: false });
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("east"), "punto de gas a 1,5 m de la izquierda");
    const before = JSON.stringify(w);
    planKitchen(w, o({ corner: {}, countertop: { material: "cuarzo" } }));
    expect(JSON.stringify(w)).toBe(before);
    expect(() => buildKitchen(w, o({ corner: {}, countertop: { material: "cuarzo" }, cutouts: { cooktop: { width: 600, depth: 490 } } }))).toThrow(/^Calado de la estufa de 600 x 490: no cabe/);
    expect(JSON.stringify(w)).toBe(before);
    const r = runCommand(w, wall("north"), "cocina en L con mesón de cuarzo y calado de la estufa de 900 x 490");
    expect(r).toMatchObject({ ok: false, message: "Calado de la estufa de 900 x 490: no cabe entre los costados de su mueble. Bajo estufa mide 600 y entre sus costados quedan 564 mm: el calado puede medir hasta 564 de ancho." });
    expect(JSON.stringify(w)).toBe(before);
  });

  it("Blender: el mesón con calados lleva el hueco en su malla y su material con nombre", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con mesón de granito");
    const g = JSON.parse(exportGltf(w)) as { nodes: { name: string; mesh?: number; extras?: { handy?: Record<string, unknown> } }[]; meshes: { name: string; primitives: { attributes: { POSITION: number }; indices: number; material: number }[] }[]; materials: { name: string }[]; accessors: { count: number; max?: number[]; min?: number[] }[]; bufferViews: { byteOffset: number; byteLength: number }[]; buffers: { byteLength: number }[] };
    const tops = g.nodes.filter((n) => /^Mesón corrido · pieza/.test(n.name));
    expect(tops.map((n) => n.name)).toEqual(["Mesón corrido · pieza 1 de 2", "Mesón corrido · pieza 2 de 2"]);
    for (const n of tops) {
      const mesh = g.meshes[n.mesh!], prim = mesh.primitives[0];
      // Más vértices que una caja (24): los cuadros alrededor del hueco y sus cuatro paredes.
      expect(g.accessors[prim.attributes.POSITION].count).toBeGreaterThan(24);
      expect(g.materials[prim.material].name).toBe("Mesón de granito 20 mm");
      expect(n.extras!.handy!.cutouts).toHaveLength(1);
    }
    // La pieza 1 mide 2100 x 20 x 638 (en metros) y el buffer cuadra con sus vistas, alineadas a 4 bytes.
    const p1 = g.accessors[g.meshes[tops[0].mesh!].primitives[0].attributes.POSITION];
    expect([p1.max![0] - p1.min![0], p1.max![1] - p1.min![1], p1.max![2] - p1.min![2]].map((v) => Math.round(v * 1000))).toEqual([2100, 20, 638]);
    for (const v of g.bufferViews) expect(v.byteOffset % 4).toBe(0);
    const last = g.bufferViews[g.bufferViews.length - 1];
    expect(g.buffers[0].byteLength).toBeGreaterThanOrEqual(last.byteOffset + last.byteLength);
    // Con melamina, también lleva los huecos; un mueble sin calados sigue siendo cajas.
    const mel = kitchen();
    runCommand(mel.w, mel.wall("north"), "cocina");
    const gm = JSON.parse(exportGltf(mel.w)) as typeof g;
    const top = gm.nodes.find((n) => n.name === "Mesón corrido")!;
    expect(gm.meshes[top.mesh!].name).toBe("Bajo 1 · Mesón corrido");
    expect(gm.materials[gm.meshes[top.mesh!].primitives[0].material].name).toBe("white");
  });
});

describe("mesón y calados: las frases", () => {
  /** La frase sobre el muro norte, y lo mismo pedido al motor en un cuarto gemelo: el mismo mundo y la misma respuesta. */
  function same(text: string, opts: Partial<KitchenOptions>, size: { width?: number; depth?: number } = {}) {
    const a = kitchen(size), b = kitchen(size);
    const r = runCommand(a.w, a.wall("north"), text);
    expect(r.ok, `${text}: ${r.message}`).toBe(true);
    const { plan } = buildKitchen(b.w, { roomId: b.room.id, wall: "north", ...opts });
    expect(a.w.items, text).toEqual(b.w.items);
    expect(r.message, text).toBe(describeKitchen(plan).join(" "));
    return r;
  }
  /** La frase falla como el motor con esas opciones, y no deja nada. */
  function fails(text: string, opts: Partial<KitchenOptions>) {
    const a = kitchen(), b = kitchen(), before = JSON.stringify(a.w);
    const r = runCommand(a.w, a.wall("north"), text);
    let m = "";
    try { buildKitchen(b.w, { roomId: b.room.id, wall: "north", ...opts }); } catch (e) { m = (e as Error).message; }
    expect(m, text).not.toBe("");
    expect(r, text).toEqual({ ok: false, understood: true, message: m });
    expect(JSON.stringify(a.w), text).toBe(before);
  }

  it("el material: granito, cuarzo, postformado; \"mesón\", \"meson en\", \"encimera\"; en L y con isla", () => {
    same("cocina con mesón de granito", { countertop: { material: "granito" } });
    same("cocina con meson en granito", { countertop: { material: "granito" } });
    same("cocina con encimera de cuarzo", { countertop: { material: "cuarzo" } });
    same("cocina con mesón postformado", { countertop: { material: "postformado" } });
    same("cocina en L con isla y mesón de cuarzo", { corner: {}, island: true, countertop: { material: "cuarzo" } }, { depth: 4500, width: 5000 });
    same("Cocina con Mesón de Granito", { countertop: { material: "granito" } });
    // En plural también: "mesones", "encimeras".
    same("cocina con mesones de granito", { countertop: { material: "granito" } });
    same("cocina con encimeras de cuarzo", { countertop: { material: "cuarzo" } });
  });

  it("\"cocina con mesón de melamina\" y \"cocina\": como hoy", () => {
    same("cocina con mesón de melamina", {});
    same("cocina", {});
  });

  it("los calados: \"calado del lavaplatos de 76 x 44\", \"calado de la estufa de 56 x 49\"; \"lavaplatos de 78 x 48\" y \"estufa de empotrar de 58 x 50\" se leen igual y aquí no caben", () => {
    same("cocina con calado del lavaplatos de 76 x 44", { cutouts: { sink: { width: 760, depth: 440 } } });
    same("cocina con calado de la estufa de 56 x 49", { cutouts: { cooktop: { width: 560, depth: 490 } } });
    same("cocina con lavaplatos de 70 x 45", { cutouts: { sink: { width: 700, depth: 450 } } });
    same("cocina con estufa de empotrar de 52 x 48", { cutouts: { cooktop: { width: 520, depth: 480 } } });
    same("cocina con calado del lavaplatos de 700 x 450 mm y calado de la estufa de 540 x 480 mm", { cutouts: { sink: { width: 700, depth: 450 }, cooktop: { width: 540, depth: 480 } } });
    // 78 y 58 de ancho no caben entre los costados de un módulo de 800 y de 600: el error lo dice con sus números.
    fails("cocina con lavaplatos de 78 x 48", { cutouts: { sink: { width: 780, depth: 480 } } });
    fails("cocina con estufa de empotrar de 58 x 50", { cutouts: { cooktop: { width: 580, depth: 500 } } });
    fails("cocina con calado del lavaplatos de 120 x 44", { cutouts: { sink: { width: 1200, depth: 440 } } });
  });

  it("el material y las medidas no se leen como largo, arranque, ancho de un aparato ni mueble suelto; lo demás sale igual", () => {
    same("cocina de 3 m con mesón de granito", { length: 3000, countertop: { material: "granito" } });
    same("cocina con nevera y mesón de cuarzo", { appliances: [{ type: "fridge" }], countertop: { material: "cuarzo" } });
    same("cocina con lavavajillas, calado del lavaplatos de 74 x 44 y mesón postformado", { appliances: [{ type: "dishwasher" }], cutouts: { sink: { width: 740, depth: 440 } }, countertop: { material: "postformado" } });
    same("cocina con mesón de granito a 20 cm de la izquierda", { from: 200, countertop: { material: "granito" } });
    same("cocina con estufa de empotrar de 52 x 48 y horno", { appliances: [{ type: "oven" }], cutouts: { cooktop: { width: 520, depth: 480 } } });
    same("cocina con nevera de 80 cm y calado del lavaplatos de 72 x 44", { appliances: [{ type: "fridge", width: 800 }], cutouts: { sink: { width: 720, depth: 440 } } });
    same("cocina sin altos con mesón de cuarzo y tomas", { uppers: false, outlets: true, countertop: { material: "cuarzo" } });
  });

  it("fuera de la orden de cocina, lo de hoy: un mueble con cubierta, un punto de lavaplatos", () => {
    const a = kitchen({ points: false }), b = kitchen({ points: false });
    expect(runCommand(a.w, a.wall("north"), "gabinete de 80 x 90 x 60 con cubierta de granito").message).toBe(runCommand(b.w, b.wall("north"), "gabinete de 80 x 90 x 60 con cubierta").message);
    expect(a.w.items).toEqual(b.w.items);
    expect(runCommand(a.w, a.wall("north"), "punto de lavaplatos a 1 m de la izquierda").ok).toBe(true);
  });
});

describe("mesón por metro: lo que se queda al cambiar otra cosa, lo que va debajo y las cuentas", () => {
  const cabinetWorld = () => {
    const w = createWorld("Casa");
    const room = addRoom(w, { name: "Cocina", width: 4000, depth: 3000, height: 2400 });
    return { w, room, south: { kind: "wall", roomId: room.id, wall: "south" } as Selection };
  };

  it("el vuelo, el radio y las esquinas no le cambian el material, los calados ni las uniones a la cubierta", () => {
    const { w, room, south } = cabinetWorld();
    runCommand(w, south, "gabinete de 80 x 90 x 60 con 2 puertas");
    const g = w.items[0], sel = { kind: "item", itemId: g.id } as Selection;
    runCommand(w, sel, "ponle cubierta de granito");
    expect(runCommand(w, sel, "esquinas redondeadas").message).toBe("Gabinete: cubierta de granito, de 20 mm, que vuela 20 mm al frente, con las 2 esquinas del frente redondeadas a R50 mm. Se compra por metro y la corta la tienda. La altura total sigue en 900 mm.");
    expect(g.params.countertop).toEqual({ material: "granito", cornerRadius: 50, roundAll: false });
    expect(pieces(g).map((p) => [p.thickness, p.y, p.materialId])).toEqual([[20, 880, "countertop-granito"]]);
    expect(runCommand(w, sel, "vuelo 3 cm").message).toBe("Gabinete: cubierta de granito, de 20 mm, que vuela 30 mm al frente, con las 2 esquinas del frente redondeadas a R50 mm. Se compra por metro y la corta la tienda. La altura total sigue en 900 mm.");
    expect(runCommand(w, sel, "esquinas rectas").message).toBe("Gabinete: cubierta de granito, de 20 mm, que vuela 30 mm al frente, con esquinas rectas. Se compra por metro y la corta la tienda. La altura total sigue en 900 mm.");
    expect(runCommand(w, sel, "ponle cubierta").message).toBe("Gabinete: cubierta de granito, de 20 mm, que vuela 30 mm al frente. Se compra por metro y la corta la tienda. La altura total sigue en 900 mm.");
    expect(g.params.countertop).toEqual({ material: "granito", overhang: 30 });
    // Con calados y uniones: el vuelo los deja como estaban.
    const long = placeCabinet(w, { roomId: room.id, wall: "north", offset: 0, name: "Largo", params: { width: 3200, height: 900, depth: 600, doors: 0, shelves: 1, countertop: { material: "granito", cutouts: [{ kind: "sink", x: 1220, y: 50, width: 760, depth: 440 }], joints: [1000] } } });
    const ls = { kind: "item", itemId: long.id } as Selection;
    expect(runCommand(w, ls, "vuelo 3 cm").ok).toBe(true);
    expect(long.params.countertop).toEqual({ material: "granito", overhang: 30, cutouts: [{ kind: "sink", x: 1220, y: 50, width: 760, depth: 440 }], joints: [1000] });
    expect(pieces(long).map((p) => [p.length, p.thickness, p.cutouts.length])).toEqual([[1000, 20, 0], [2200, 20, 1]]);
    // Redondear una cubierta de piedra que va en dos piezas no se puede: error, y nada cambia.
    const before = JSON.stringify(long.params);
    expect(runCommand(w, ls, "esquinas redondeadas")).toEqual({ ok: false, understood: true, message: "Una cubierta con esquinas redondeadas va en una sola pieza, y esta de granito saldría en 2." });
    expect(JSON.stringify(long.params)).toBe(before);
  });

  it("otras formas de pedir el material del mueble: \"cambia el mesón a cuarzo\", \"vuelve a melamina\", \"pásalo a granito\"", () => {
    const { w, south } = cabinetWorld();
    runCommand(w, south, "gabinete de 80 x 90 x 60 con 2 puertas y cubierta");
    const g = w.items[0], sel = { kind: "item", itemId: g.id } as Selection, before = JSON.stringify(g.params);
    expect(runCommand(w, sel, "cambia el mesón a cuarzo").message).toBe("Gabinete: cubierta de cuarzo, de 20 mm. El cuerpo queda de 880 mm y el alto total sigue en 900. Se compra por metro y la corta la tienda.");
    expect(g.params.countertop).toEqual({ material: "cuarzo" });
    expect(runCommand(w, sel, "vuelve a melamina").message).toBe("Gabinete: cubierta de melamina, del mismo tablero. El cuerpo queda de 882 mm y el alto total sigue en 900.");
    expect(JSON.stringify(g.params)).toBe(before);
    expect(runCommand(w, sel, "pásalo a granito").ok).toBe(true);
    expect(g.params.countertop).toEqual({ material: "granito" });
    expect(runCommand(w, sel, "mesón postformado").message).toBe("Gabinete: cubierta postformada, de 28 mm. El cuerpo queda de 872 mm y el alto total sigue en 900. Se compra por metro y la corta la tienda.");
  });

  it("un mesón más grueso que no cabe sobre lo que va debajo: error con sus números y nada cambia; pedido al armar, el mesón se parte", () => {
    const dishwasher = (k: ReturnType<typeof kitchen>) => placeCabinet(k.w, { roomId: k.room.id, wall: "north", offset: 1600, name: "Lavavajillas", params: { width: 600, height: 875, depth: 600 }, appliance: { type: "dishwasher" } });
    const k = kitchen();
    dishwasher(k);
    runCommand(k.w, k.wall("north"), "cocina");
    // En melamina, el mesón corrido pasa sobre él: su cara de abajo queda a 882.
    expect(named(k.w, "Bajo 1").params.countertop!.span).toBe(4000);
    const before = JSON.stringify(k.w.items), sel = { kind: "item", itemId: named(k.w, "Bajo 1").id } as Selection;
    expect(runCommand(k.w, sel, "mesón postformado")).toEqual({ ok: false, understood: true, message: "Lavavajillas mide 875 mm de alto y bajo un mesón postformado caben 872 mm. El mesón sigue de melamina." });
    expect(JSON.stringify(k.w.items)).toBe(before);
    // En granito caben 880: sí cambia.
    expect(runCommand(k.w, sel, "mesón de granito").ok).toBe(true);
    expect(named(k.w, "Bajo 1").params.countertop!.material).toBe("granito");
    // Pedida así al armar: el mesón postformado no pasa sobre el lavavajillas, va en dos tramos.
    const twin = kitchen();
    dishwasher(twin);
    expect(runCommand(twin.w, twin.wall("north"), "cocina con mesón postformado").ok).toBe(true);
    expect(twin.w.items.filter((i) => i.params.countertop).map((i) => [i.name, i.params.countertop!.span])).toEqual([["Bajo 1", 1600], ["Cajonera de cocina", 1800]]);
  });

  it("si un mueble del mesón no se puede con el material nuevo, ninguno cambia", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina");
    // Tres cajones de 252 caben en un cuerpo de 882, no en uno de 872.
    updateItem(w, named(w, "Cajonera de cocina").id, { params: { drawerHeight: 252 } });
    const before = JSON.stringify(w.items);
    const r = runCommand(w, { kind: "item", itemId: named(w, "Bajo 1").id }, "mesón postformado");
    expect(r).toEqual({ ok: false, understood: true, message: "No caben 3 cajones de 252 mm en 872 mm de alto." });
    expect(JSON.stringify(w.items)).toBe(before);
  });

  it("los metros: cada mesón redondeado a 10 cm por su cuenta, sus piezas juntas", async () => {
    // L con isla en cuarzo: 4000 (en dos piezas de 2000), 2812 y 1560 = 4,0 + 2,9 + 1,6 = 8,5 m. Redondeando el total (8372) saldrían 8,4.
    const k = kitchen({ depth: 3450 });
    const r = runCommand(k.w, k.wall("north"), "cocina en L con isla y mesón de cuarzo");
    expect(r.message).toContain("Mesón de cuarzo 20 mm: 8372 mm en total, en 4 piezas.");
    expect(k.w.items.filter((i) => i.params.countertop).flatMap((i) => pieces(i).map((p) => p.length))).toEqual([2000, 2000, 2812, 1560]);
    expect((await quoteWorld(k.w, providers)).lines.filter((l) => l.category === "countertop").map((l) => [l.description, l.qty])).toEqual([["Mesón de cuarzo 20 mm", 8.5]]);
    // Un mesón de 7000 en tres piezas (2430, 2237, 2333) son 7,0 m: no 2,5 + 2,3 + 2,4 = 7,2.
    const long = kitchen({ width: 7000, points: false });
    runCommand(long.w, long.wall("north"), "punto de lavaplatos a 2 m de la izquierda");
    runCommand(long.w, long.wall("north"), "punto de gas a 5 m de la izquierda");
    runCommand(long.w, long.wall("north"), "cocina de 7 m con mesón de granito");
    expect((await quoteWorld(long.w, providers)).lines.filter((l) => l.category === "countertop").map((l) => [l.description, l.qty, l.total])).toEqual([["Mesón de granito 20 mm", 7, 840]]);
  });

  it("la nota de las piezas dice que la unión va sobre un costado solo cuando es así", () => {
    // En la L, el mesón del norte va de 0 a 4000 y sus costados quedan a 20 de un calado (1600, 2400, 3000): la unión se corre a 2000.
    const { w, o } = kitchen();
    const plan = planKitchen(w, o({ corner: {}, countertop: { material: "granito" } }));
    expect(plan.modules[0].params.countertop!.joints).toEqual([2000]);
    expect(plan.notes).toContain("El mesón de granito va en 2 piezas, de 2000 y 2000 mm: la pieza más larga que se vende mide 3000.");
    // En postformado, la esquina lleva su herraje; sin "dos piezas", que las cuenta cada muro.
    expect(plan.corner!.notes).toContain("Mesón: el de cada muro se une a tope con el del otro en la esquina. Esa unión la hace el instalador de la tienda.");
    const post = planKitchen(w, o({ corner: {}, countertop: { material: "postformado" } }));
    expect(post.corner!.notes).toContain("Mesón: el de cada muro se une a tope con el del otro en la esquina, con herraje de unión de mesón por debajo.");
    expect(planKitchen(w, o({ corner: {} })).corner!.notes).toContain("Mesón: va en dos piezas, una por muro, unidas a tope en la esquina con herraje de unión de mesón por debajo. Si lo haces en piedra, el corte a 45° lo hace quien lo corte.");
  });

  it("en piedra, el costado de remate no lleva tornillos de cubierta ni silicona; en melamina sí", () => {
    const build = (countertop?: KitchenOptions["countertop"]) => {
      const { w, room, o } = kitchen({ points: false });
      addFixture(w, room.id, "lavaplatos", "north", 1100);
      buildKitchen(w, o({ length: 1600, appliances: [{ type: "dishwasher" }], ...(countertop ? { countertop } : {}) }));
      return itemModel(w.items.find((i) => i.params.panelOnly)!).hardware.map((h) => h.id);
    };
    expect(build()).toEqual(expect.arrayContaining(["countertop-screw", "sink-silicone"]));
    const stone = build({ material: "granito" });
    expect(stone).not.toContain("countertop-screw");
    expect(stone).not.toContain("sink-silicone");
  });

  it("la isla de piedra de más de 2,44 m no dice que no sale de un tablero", () => {
    const notes = (countertop?: KitchenOptions["countertop"]) => {
      const { w, o } = kitchen({ width: 5000, depth: 5000 });
      return buildKitchen(w, o({ island: { width: 2800 }, ...(countertop ? { countertop } : {}) })).plan.island!.notes;
    };
    expect(notes().some((n) => n.startsWith("Isla: su mesón mide 2800 mm"))).toBe(true);
    expect(notes({ material: "granito" }).some((n) => /su mesón mide|tablero de 2,44/.test(n))).toBe(false);
  });

  it("el calado de costumbre se angosta hasta 360 en el lavaplatos y hasta 400 en la estufa", () => {
    // Un mueble de 420 dentro de un mesón: entre costados, con 20 de holgura, caben 380.
    const top = (kind: "sink" | "cooktop") => () => generateCabinet({ width: 420, height: 900, depth: 600, countertop: { lead: 100, span: 1000, cutouts: [{ kind }] } });
    expect(top("cooktop")).toThrow("Calado de la estufa: no cabe. Sobre este mueble caben 380 mm de ancho y pide 400 o más.");
    expect(top("sink")().panels.find((p) => p.id === "countertop")!.cutouts).toEqual([{ kind: "sink", x: 120, y: 50, width: 380, depth: 440, radius: 10 }]);
  });

  it("un aparato metido en un mueble abierto queda bajo la cara de abajo del mesón, según lo que mide", () => {
    const cab = (countertop: object): PlacedItem => ({ id: "c", name: "Bajo horno", roomId: "r", kind: "cabinet", wall: "north", offset: 0, elevation: 0, params: { width: 600, height: 900, depth: 560, countertop } }) as PlacedItem;
    // Sube hasta 860: bajo una cubierta de 18 queda hasta 864; bajo una postformada de 28, hasta 854.
    const oven = { id: "a", name: "Horno", roomId: "r", kind: "appliance", wall: "north", offset: 18, elevation: 18, params: { width: 564, height: 842, depth: 540 } } as PlacedItem;
    expect(housed(oven, cab({}))).toBe(true);
    expect(housed(oven, cab({ material: "postformado" }))).toBe(false);
    expect(housed(oven, cab({ material: "granito" }))).toBe(true);
  });

  it("Blender: el hueco va medido desde el frente, como en el mundo", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con mesón de granito");
    const g = JSON.parse(exportGltf(w)) as { nodes: { name: string; mesh?: number }[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { bufferView: number; byteOffset?: number; count: number; min: number[]; max: number[] }[]; bufferViews: { byteOffset: number }[]; buffers: { uri: string }[] };
    const buf = Buffer.from(g.buffers[0].uri.split(",")[1], "base64");
    // Los vértices de adentro son los del hueco: de dónde a dónde van a lo largo de la pieza y desde su canto de atrás, el del muro.
    const hole = (name: string) => {
      const acc = g.accessors[g.meshes[g.nodes.find((n) => n.name === name)!.mesh!].primitives[0].attributes.POSITION];
      const f = new Float32Array(buf.buffer.slice(buf.byteOffset + g.bufferViews[acc.bufferView].byteOffset + (acc.byteOffset ?? 0)), 0, acc.count * 3);
      const mm = (v: number) => Math.round(v * 1000), [x0, x1, z0, z1] = [acc.min[0], acc.max[0], acc.min[2], acc.max[2]].map(mm);
      const inner = Array.from({ length: acc.count }, (_, i) => [mm(f[3 * i]), mm(f[3 * i + 2])]).filter(([x, z]) => x > x0 && x < x1 && z > z0 && z < z1);
      const xs = inner.map((p) => p[0] - x0), zs = inner.map((p) => p[1] - z0);
      return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    };
    // El lavaplatos, de 148 a 588 desde el muro (el frente está a 638), a 820 de la punta; la estufa, de 98 a 588, a 520 de la punta de la pieza 2.
    expect(hole("Mesón corrido · pieza 1 de 2")).toEqual([820, 1580, 148, 588]);
    expect(hole("Mesón corrido · pieza 2 de 2")).toEqual([520, 1080, 98, 588]);
  });
});
