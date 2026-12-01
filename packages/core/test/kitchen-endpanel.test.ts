import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  addFixture, addOpening, addPoint, addRoom, APPLIANCES, assemblyHtml, buildAssemblyPlan, buildCutlist, buildCutPlan, buildKitchen, checkWorld, computeJoints, createWorld, cutSheetHtml, describeKitchen, describeWorld,
  exportGltf, generateCabinet, itemModel, mergedModel, planKitchen, quoteWorld, runCommand, StaticCatalogProvider, validateFurniture,
  type KitchenApplianceOption, type KitchenOptions, type KitchenPlan, type Selection, type StaticCatalog, type World,
} from "../src/index.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog-ejemplo.json", import.meta.url), "utf8")) as StaticCatalog;

/** Cuarto "Cocina" con el muro norte libre, y las opciones de la orden sobre ese muro. `sink` pone el punto de lavaplatos y `gas` el de la estufa. */
function kitchen(opts: { width?: number; sink?: number; gas?: number } = {}) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width: opts.width ?? 4000, depth: 3000, height: 2400 });
  if (opts.sink !== undefined) addFixture(w, room.id, "lavaplatos", "north", opts.sink);
  if (opts.gas !== undefined) addFixture(w, room.id, "estufa", "north", opts.gas);
  return { w, room, o: { roomId: room.id, wall: "north" } as KitchenOptions, north: { kind: "wall", roomId: room.id, wall: "north" } as Selection };
}
const DW: KitchenApplianceOption = { type: "dishwasher" };
/** La fila del piso, de izquierda a derecha: nombre, arranque y ancho. */
const row = (w: World) => w.items.filter((i) => i.wall === "north" && i.elevation === 0).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
const panelOf = (plan: KitchenPlan) => plan.modules.find((m) => m.role === "panel");
/** Los mesones del plan: dónde arranca cada uno y cuánto mide. */
const counters = (plan: KitchenPlan) => plan.modules.filter((m) => m.params.countertop?.span).map((m) => [m.name, m.offset, m.params.countertop!.span]);
/** Lo que no es el lavavajillas ni su costado: módulos de piso con su sitio, altos enteros y los demás aparatos. */
const rest = (plan: KitchenPlan, gone: [number, number]) => ({
  floor: plan.modules.filter((m) => m.elevation === 0 && m.role !== "panel" && !(m.offset < gone[1] && gone[0] < m.offset + m.params.width && (m.role === "base" || m.role === "drawers"))).map((m) => [m.role, m.offset, m.params.width]),
  high: plan.modules.filter((m) => m.elevation > 0).map((m) => [m.name, m.offset, m.elevation, m.params]),
  appliances: plan.appliances.filter((a) => a.type !== "dishwasher"),
});
const NOTE = "Costado de remate: cierra la punta junto al lavavajillas y sostiene el mesón. Va del mismo tablero, fijado al piso con dos escuadras.";
/** Los avisos con los que el costado puede nacer. */
const ALLOWED = ["drill-band", "motion-collision"];
/** Avisos que nacen con el costado: los del mundo frente al mismo mundo sin él. */
function born(w: World): string[] {
  const panel = w.items.find((i) => i.params.panelOnly)!;
  const before = checkWorld({ ...w, items: w.items.filter((i) => i !== panel) }).map((i) => i.message);
  return checkWorld(w).filter((i) => { const k = before.indexOf(i.message); if (k >= 0) before.splice(k, 1); return k < 0 && !ALLOWED.includes(i.code); }).map((i) => i.message);
}

describe("costado de remate: el lavavajillas en la punta, con un tablero que cierra y sostiene el mesón", () => {
  it("escenario de referencia: con el lavaplatos a 3,5 m el lavavajillas ya sale a la izquierda, como hoy, y nada cambia", () => {
    // El desagüe a 3500 deja el módulo del lavaplatos de 3100 a 3900: a la derecha quedan 100 mm, donde no cabe el lavavajillas.
    // A la izquierda caben los 600 y quedan 2500 para los bajos: la regla de hoy lo coloca ahí. El costado solo se prueba si no sale en ningún lado.
    const { w, north } = kitchen();
    runCommand(w, north, "punto de lavaplatos a 3,5 m de la izquierda");
    const r = runCommand(w, north, "cocina con lavavajillas");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toBe('Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo(s) con mesón corrido, 1 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Bajo 1 625 · Bajo 2 625 · Bajo 3 625 · Bajo 4 625 · Lavavajillas 600 · Bajo lavaplatos 800. Altos: Alto 1 800 · Alto 2 800 · Alto 3 800 · Alto 4 800 · Alto 5 800. Queda un remate de 100 mm a 3900 mm de la izquierda: se tapa con una regleta del mismo tablero. El mesón mide 3900 mm y no sale de un tablero de 2,44 m: se hace en dos tramos con unión, o se compra postformado o en piedra por metro. Calado del lavaplatos: 730 x 440 mm, a 50 del frente y a 3120 de la punta izquierda del mesón. Es más angosto que los 760 de costumbre, porque Bajo lavaplatos queda junto a la punta del mesón: revisa que tu lavaplatos quepa. Antes de cortar, confírmalo con la plantilla del lavaplatos. Falta por conectar: Lavavajillas (una toma eléctrica). Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final.');
    expect(row(w)).toEqual([["Bajo 1", 0, 625], ["Bajo 2", 625, 625], ["Bajo 3", 1250, 625], ["Bajo 4", 1875, 625], ["Lavavajillas", 2500, 600], ["Bajo lavaplatos", 3100, 800]]);
    expect(w.items.some((i) => i.params.panelOnly)).toBe(false);
    expect(r.message).not.toContain("Costado");
  });

  it("lavaplatos cerca de la punta izquierda: el lavavajillas entre la punta y el lavaplatos, con su costado y el remate de siempre", () => {
    // Hoy: el lavaplatos de 700 a 1500; a la izquierda caben los 600 pero quedan 100 hasta la punta, y a la derecha 100 en total. Sale sin lavavajillas.
    const { w, o } = kitchen({ sink: 1100 });
    const opts = { ...o, length: 1600, appliances: [DW] };
    const { plan } = buildKitchen(w, opts);
    // Con costado: la punta, un remate de 82, el costado de 82 a 100 y el lavavajillas de 100 a 700, pegado al lavaplatos.
    expect(row(w)).toEqual([["Costado de remate", 82, 18], ["Lavavajillas", 100, 600], ["Bajo lavaplatos", 700, 800]]);
    expect(panelOf(plan)).toEqual({ name: "Costado de remate", role: "panel", offset: 82, elevation: 0, params: { width: 18, height: 900, depth: 618, panelOnly: true, countertop: { span: 1418, cutouts: [{ kind: "sink", x: 638, y: 50, width: 730, depth: 440 }] } } });
    // El mesón arranca sobre el costado y cubre el lavavajillas y el lavaplatos.
    expect(counters(plan)).toEqual([["Costado de remate", 82, 1418]]);
    expect(plan.skipped).toEqual([]);
    const text = describeKitchen(plan);
    expect(text.slice(0, 2)).toEqual(["Cocina de 1600 mm en el muro norte, desde 0 mm de la izquierda: 1 bajo(s) con mesón corrido, 1 costado, 1 electrodoméstico(s) y 2 alto(s).", "De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800."]);
    expect(plan.notes.slice(0, 3)).toEqual([NOTE, "Queda un remate de 82 mm a 0 mm de la izquierda: se tapa con una regleta del mismo tablero.", "Queda un remate de 100 mm a 1500 mm de la izquierda: se tapa con una regleta del mismo tablero."]);
    expect(born(w)).toEqual([]);
    // Lo mismo por la orden escrita.
    const said = kitchen({ sink: 1100 });
    const r = runCommand(said.w, said.north, "cocina de 1,6 m con lavavajillas");
    expect(r.message).toContain("1 costado, 1 electrodoméstico(s)");
    expect(r.message).toContain("De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800.");
    expect(r.message).toContain(NOTE);
    expect(r.message).not.toContain("Lavavajillas: sin colocar");
  });

  it("con la estufa al otro lado: el costado en la punta contraria a ella, y lo demás queda donde quedaba", () => {
    // El desagüe a 1100 y el gas a 1900: lavaplatos de 700 a 1500 y estufa de 1600 a 2200. Entre los dos quedan 100: el lavavajillas va al otro lado.
    const { w, o } = kitchen({ sink: 1100, gas: 1900 });
    const without = planKitchen(w, o);
    const { plan } = buildKitchen(w, { ...o, appliances: [DW] });
    expect(row(w)).toEqual([["Costado de remate", 82, 18], ["Lavavajillas", 100, 600], ["Bajo lavaplatos", 700, 800], ["Bajo estufa", 1600, 600], ["Cajonera de cocina", 2200, 600], ["Bajo 1", 2800, 600], ["Bajo 2", 3400, 600]]);
    expect(counters(plan)).toEqual([["Costado de remate", 82, 3918]]);
    expect(describeKitchen(plan)[0]).toBe("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo(s) con mesón corrido, 1 costado, 1 electrodoméstico(s) y 5 alto(s).");
    // Lo que no es el lavavajillas ni su costado no se mueve: los módulos, la estufa y los altos son los de la cocina sin lavavajillas.
    expect(rest(plan, [0, 700])).toEqual(rest(without, [0, 700]));
    expect(without.modules.filter((m) => m.elevation === 0).map((m) => [m.name, m.offset, m.params.width])).toEqual([["Bajo 1", 0, 700], ["Bajo lavaplatos", 700, 800], ["Bajo estufa", 1600, 600], ["Cajonera de cocina", 2200, 600], ["Bajo 2", 2800, 600], ["Bajo 3", 3400, 600]]);
    expect(born(w)).toEqual([]);
    expect(checkWorld(w).filter((i) => /Costado de remate/.test(i.message))).toEqual([]);

    // Espejo: el gas a la izquierda y el lavaplatos cerca de la punta derecha. El costado queda bajo el mesón, que termina sobre él.
    const mirror = kitchen({ sink: 2900, gas: 2100 });
    const m = buildKitchen(mirror.w, { ...mirror.o, appliances: [DW] }).plan;
    expect(row(mirror.w).slice(-3)).toEqual([["Bajo lavaplatos", 2500, 800], ["Lavavajillas", 3300, 600], ["Costado de remate", 3900, 18]]);
    expect(panelOf(m)!.params).toEqual({ width: 18, height: 900, depth: 618, panelOnly: true, underCountertop: true });
    expect(counters(m)).toEqual([["Bajo 1", 0, 3918]]);
    expect(m.notes).toContain("Queda un remate de 82 mm a 3918 mm de la izquierda: se tapa con una regleta del mismo tablero.");
    expect(born(mirror.w)).toEqual([]);
  });

  it("con nevera en esa punta: el costado junto a la nevera, con lo que sobra como remate", () => {
    // Nevera de 0 a 750 con su aire; lavaplatos de 1400 a 2200 y estufa de 2300 a 2900. Entre la nevera y el lavaplatos quedan 650: 600 y 50 de sobra.
    const { w, o } = kitchen({ sink: 1800, gas: 2600 });
    const opts = { ...o, appliances: [{ type: "fridge" }, DW] as KitchenApplianceOption[] };
    const without = planKitchen(w, { ...o, appliances: [{ type: "fridge" }] });
    const { plan } = buildKitchen(w, opts);
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Costado de remate", 782, 18], ["Lavavajillas", 800, 600], ["Bajo lavaplatos", 1400, 800], ["Bajo estufa", 2300, 600], ["Cajonera de cocina", 2900, 550], ["Bajo 1", 3450, 550]]);
    expect(plan.notes).toContain("Queda un remate de 32 mm a 750 mm de la izquierda: se tapa con una regleta del mismo tablero.");
    expect(counters(plan)).toEqual([["Costado de remate", 782, 3218]]);
    // La nevera, su puente, los altos y los demás módulos, donde quedaban.
    expect(rest(plan, [750, 1400])).toEqual(rest(without, [750, 1400]));
    expect(born(w)).toEqual([]);
  });

  it("con torre: el costado entre la torre y el lavavajillas, sin tocar la torre ni el mesón que no pasa por ella", () => {
    const { w, o } = kitchen({ sink: 2400, gas: 3200 });
    const tower = [{ type: "fridge" }, { type: "oven", tower: true }] as KitchenApplianceOption[];
    const without = planKitchen(w, { ...o, appliances: tower });
    const { plan } = buildKitchen(w, { ...o, appliances: [...tower, DW] });
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Torre · bajo", 750, 600], ["Costado de remate", 1382, 18], ["Lavavajillas", 1400, 600], ["Bajo lavaplatos", 2000, 800], ["Bajo estufa", 2900, 600], ["Cajonera de cocina", 3500, 500]]);
    expect(plan.notes).toContain("Queda un remate de 32 mm a 1350 mm de la izquierda: se tapa con una regleta del mismo tablero.");
    expect(counters(plan)).toEqual([["Costado de remate", 1382, 2618]]);
    expect(describeKitchen(plan)[0]).toBe("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 3 bajo(s) con mesón corrido, 1 costado, 3 electrodoméstico(s), 1 torre y 5 alto(s).");
    expect(describeKitchen(plan)[1]).toBe("De izquierda a derecha: Nevera 700 · Torre de horno 600 (con Horno) · Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800 · Bajo estufa 600 · Cajonera de cocina 500.");
    expect(rest(plan, [1350, 2000])).toEqual(rest(without, [1350, 2000]));
    expect(born(w)).toEqual([]);

    // Sin nevera, la torre en la punta lejana del lavaplatos y el costado junto a ella.
    const bare = kitchen({ sink: 1700 });
    const b = buildKitchen(bare.w, { ...bare.o, length: 2400, appliances: [{ type: "oven", tower: true }, DW] }).plan;
    expect(row(bare.w)).toEqual([["Torre · bajo", 0, 600], ["Costado de remate", 682, 18], ["Lavavajillas", 700, 600], ["Bajo lavaplatos", 1300, 800], ["Bajo 1", 2100, 300]]);
    expect(b.notes).toContain("Queda un remate de 82 mm a 600 mm de la izquierda: se tapa con una regleta del mismo tablero.");
  });

  it("lavavajillas de 450: el costado después de sus 450 mm, y el remate es más ancho", () => {
    const { w, o } = kitchen({ sink: 1100 });
    const { plan } = buildKitchen(w, { ...o, length: 1600, appliances: [{ type: "dishwasher", width: 450 }] });
    expect(row(w)).toEqual([["Costado de remate", 232, 18], ["Lavavajillas", 250, 450], ["Bajo lavaplatos", 700, 800]]);
    expect(plan.notes).toContain("Queda un remate de 232 mm a 0 mm de la izquierda: se tapa con una regleta del mismo tablero.");
    expect(counters(plan)).toEqual([["Costado de remate", 232, 1268]]);
  });

  it("donde hoy ya sale no cambia nada: ni costado ni nota", () => {
    const { w, o } = kitchen({ sink: 1600, gas: 3200 });
    const { plan } = buildKitchen(w, { ...o, appliances: [DW] });
    expect(panelOf(plan)).toBeUndefined();
    expect(plan.notes).not.toContain(NOTE);
    expect(row(w)).toEqual([["Bajo 1", 0, 600], ["Lavavajillas", 600, 600], ["Bajo lavaplatos", 1200, 800], ["Bajo 2", 2000, 450], ["Cajonera de cocina", 2450, 450], ["Bajo estufa", 2900, 600], ["Bajo 3", 3500, 500]]);
    // Y sin lavavajillas pedido, ninguna cocina lleva costado.
    const short = kitchen({ sink: 1100 });
    expect(panelOf(planKitchen(short.w, { ...short.o, length: 1600 }))).toBeUndefined();
  });

  it("si ni con costado cabe, el motivo de hoy con sus números", () => {
    // 1410 mm: el lavaplatos de 610 a 1410 y a la izquierda 610. El lavavajillas cabe, pero después de él quedan 10 y el tablero mide 18.
    const { w, o } = kitchen({ sink: 1100 });
    const plan = planKitchen(w, { ...o, length: 1410, appliances: [DW] });
    expect(panelOf(plan)).toBeUndefined();
    expect(plan.skipped).toEqual([{ type: "dishwasher", reason: "Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 610 mm a la izquierda del lavaplatos y 0 a la derecha." }]);
    expect(plan.notes).not.toContain(NOTE);
    expect(plan.modules.filter((m) => m.elevation === 0).map((m) => [m.name, m.offset, m.params.width])).toEqual([["Bajo 1", 0, 610], ["Bajo lavaplatos", 610, 800]]);
    // Con 17 tampoco; con 18 justos, el costado va contra el muro, sin remate.
    expect(panelOf(planKitchen(w, { ...o, length: 1417, appliances: [DW] }))).toBeUndefined();
    const exact = planKitchen(w, { ...o, length: 1418, appliances: [DW] });
    expect(panelOf(exact)!.offset).toBe(0);
    expect(exact.notes.some((n) => /^Queda un remate/.test(n))).toBe(false);
    // Lavaplatos pegado a la punta: no cabe el lavavajillas en ningún lado, con costado o sin él.
    const tight = planKitchen(w, { ...o, length: 1300, appliances: [DW] });
    expect(panelOf(tight)).toBeUndefined();
    expect(tight.skipped.map((s) => s.reason)).toEqual(["Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 500 mm a la izquierda del lavaplatos y 0 a la derecha."]);
  });

  it("tampoco se pone si nacería con un aviso: junto a una puerta del muro vecino, queda el motivo de hoy", () => {
    // Una puerta en el muro oeste, pegada a la esquina: el costado quedaría frente a ella. Los bajos de hoy también, pero el costado no nace con avisos nuevos.
    // La puerta abre hacia afuera: si abriera hacia la cocina, la fila ya no entraría en su barrido (abajo).
    const { w, room, o } = kitchen({ sink: 1100 });
    addOpening(w, room.id, { wall: "west", type: "door", offset: 2150, width: 800, height: 2050, swing: "out" });
    const plan = planKitchen(w, { ...o, length: 1600, appliances: [DW] });
    expect(panelOf(plan)).toBeUndefined();
    expect(plan.skipped.map((s) => s.reason)).toEqual(["Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 700 mm a la izquierda del lavaplatos y 100 a la derecha."]);
    // Abriendo hacia la cocina (sin sentido, como hoy), la hoja barre la esquina: con bisagra en z 850 y 800 de radio, en la franja de 618 de la fila llega
    // hasta x = √(800² − 232²) ≈ 766. La fila arranca ahí, fuera del barrido.
    const swing = kitchen({ sink: 1100 });
    addOpening(swing.w, swing.room.id, { wall: "west", type: "door", offset: 2150, width: 800, height: 2050 });
    const inPlan = planKitchen(swing.w, { ...swing.o, length: 1600, appliances: [DW] });
    expect(inPlan.from).toBe(766);
  });

  it("junto a una estufa de piso o un aparato bajo no se pone: queda el motivo de hoy y la fila de hoy", () => {
    // El costado cierra contra la punta o contra un aparato alto. Junto a una estufa de piso la cajonera cambiaría de lado; junto a una lavadora, el mesón seguiría por encima.
    const TODAY = "Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 0 mm a la izquierda del lavaplatos y 700 a la derecha.";
    const floor = (p: KitchenPlan) => p.modules.filter((m) => m.elevation === 0).map((m) => [m.name, m.offset, m.params.width]);
    // Estufa de piso nueva, sobre el gas a 1,8 m: entre el lavaplatos y ella quedan 700, la cajonera de hoy.
    const fresh = kitchen({ sink: 400 });
    runCommand(fresh.w, fresh.north, "punto de gas a 1,8 m de la izquierda");
    const range = [{ type: "range" }] as KitchenApplianceOption[];
    const p1 = planKitchen(fresh.w, { ...fresh.o, appliances: [...range, DW] });
    expect(panelOf(p1)).toBeUndefined();
    expect(p1.notes).not.toContain(NOTE);
    expect(p1.skipped.map((s) => s.reason)).toEqual([TODAY]);
    expect(floor(p1)).toEqual(floor(planKitchen(fresh.w, { ...fresh.o, appliances: range })));
    expect(floor(p1).slice(0, 2)).toEqual([["Bajo lavaplatos", 0, 800], ["Cajonera de cocina", 800, 700]]);
    // Por la orden escrita, igual.
    const r = runCommand(fresh.w, fresh.north, "cocina con estufa de piso y lavavajillas");
    expect(r.message).toContain("De izquierda a derecha: Bajo lavaplatos 800 · Cajonera de cocina 700 · Estufa de piso 600 · Bajo 1 633");
    expect(r.message).not.toContain("Costado");

    // Estufa de piso, lavadora o secadora que ya estaban a 1,45 m: entre el lavaplatos y el aparato quedan 650.
    for (const [said, first] of [["estufa", "Cajonera de cocina"], ["lavadora", "Bajo 1"], ["secadora", "Bajo 1"]]) {
      const { w, o, north } = kitchen({ sink: 400 });
      expect(runCommand(w, north, `${said} a 1,45 m de la izquierda`).ok).toBe(true);
      const plan = planKitchen(w, { ...o, appliances: [DW] });
      expect(panelOf(plan), said).toBeUndefined();
      expect(plan.notes).not.toContain(NOTE);
      expect(plan.skipped.map((s) => s.reason)).toEqual([TODAY.replace("700 a la derecha", "650 a la derecha")]);
      expect(floor(plan)).toEqual(floor(planKitchen(w, o)));
      expect(floor(plan)[1]).toEqual([first, 800, 650]);
    }
  });

  it("orden de lados: sin estufa, primero el lado con menos espacio libre", () => {
    // Lavaplatos de 700 a 1500. Con 2250 mm quedan 700 a la izquierda y 750 a la derecha: en los dos cabe el costado y va a la izquierda.
    const { w, o } = kitchen({ sink: 1100 });
    const left = planKitchen(w, { ...o, length: 2250, appliances: [DW] });
    expect(panelOf(left)!.offset).toBe(82);
    expect(left.appliances.find((a) => a.type === "dishwasher")!.offset).toBe(100);
    expect(describeKitchen(left)[1]).toBe("De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800 · Bajo 1 750.");
    // Con 2150 quedan 700 y 650: ahora el de menos espacio es el derecho, y el costado va ahí.
    const right = planKitchen(w, { ...o, length: 2150, appliances: [DW] });
    expect(panelOf(right)!.offset).toBe(2100);
    expect(right.appliances.find((a) => a.type === "dishwasher")!.offset).toBe(1500);
    expect(describeKitchen(right)[1]).toBe("De izquierda a derecha: Bajo 1 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Costado 18.");
  });

  it("el costado no sale de la cocina pedida: con 17 mm de sobra al final del tramo, el motivo de hoy", () => {
    // Lavaplatos de 0 a 800 y cocina de 1417: el lavavajillas iría de 800 a 1400 y el tablero no cabe en los 17 que quedan, aunque el muro siga.
    const { w, o } = kitchen({ sink: 400 });
    const plan = planKitchen(w, { ...o, length: 1417, appliances: [DW] });
    expect(panelOf(plan)).toBeUndefined();
    expect(plan.skipped.map((s) => s.reason)).toEqual(["Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 0 mm a la izquierda del lavaplatos y 617 a la derecha."]);
    expect(Math.max(...plan.modules.map((m) => m.offset + m.params.width))).toBe(1417);
  });

  it("un punto de gas en el relleno no cambia el mueble que lo tapa: el lavavajillas con costado no lo acomoda", () => {
    // Cuarto de 2130: lavaplatos de 618 a 1418 y el gas a 1610, dentro del bajo de la derecha. Sin lavavajillas ese bajo lleva sus dos puertas.
    const { w, o } = kitchen({ width: 2130, sink: 1018, gas: 1610 });
    const without = planKitchen(w, { ...o, uppers: false });
    const plan = planKitchen(w, { ...o, uppers: false, appliances: [DW] });
    expect(panelOf(plan)!.offset).toBe(0);
    expect(describeKitchen(plan)[1]).toBe("De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800 · Bajo 1 712.");
    // Fuera de la zona del lavavajillas, los módulos son los mismos, con sus puertas.
    const kept = (p: KitchenPlan) => p.modules.filter((m) => m.offset >= 618).map((m) => [m.role, m.offset, m.params]);
    expect(kept(plan)).toEqual(kept(without));
    expect(kept(plan)[1]).toEqual(["base", 1418, expect.objectContaining({ width: 712, doors: 2 })]);
  });

  it("con tomas: la del lavavajillas sale como siempre, detrás de él, y las del mesón cuentan el tramo sobre el costado", () => {
    const { w, room, o } = kitchen({ sink: 1100, gas: 1900 });
    const { plan, points } = buildKitchen(w, { ...o, appliances: [DW], outlets: true });
    expect(plan.points).toEqual([
      { name: "Toma · lavavajillas", offset: 400, height: 300, for: "Lavavajillas" },
      { name: "Toma · mesón", offset: 400, height: 1100 }, { name: "Toma · mesón", offset: 2788, height: 1100 }, { name: "Toma · mesón", offset: 3563, height: 1100 },
    ]);
    expect(points).toHaveLength(4);
    expect(describeKitchen(plan)).toContain("Tomas nuevas, con protección GFCI: lavavajillas a 400 mm de la izquierda y 300 del piso; 3 sobre el mesón a 1100 del piso, a 400, 2788 y 3563 mm.");
    expect((room.points ?? []).filter((p) => p.kind === "outlet").every((p) => p.gfci)).toBe(true);
    // Ninguna queda tapada por el costado, ni le falta la toma al lavavajillas.
    expect(checkWorld(w).filter((i) => i.code === "point-covered" || i.code === "missing-connection")).toEqual([]);
    expect(born(w)).toEqual([]);
  });

  it("los altos no cambian: el costado no toca nada arriba", () => {
    const { w, o } = kitchen({ sink: 1100, gas: 1900 });
    const up = (p: KitchenPlan) => p.modules.filter((m) => m.elevation > 0);
    expect(up(planKitchen(w, { ...o, appliances: [DW] }))).toEqual(up(planKitchen(w, o)));
    const fridge = kitchen({ sink: 1800, gas: 2600 });
    expect(up(planKitchen(fridge.w, { ...fridge.o, appliances: [{ type: "fridge" }, DW] }))).toEqual(up(planKitchen(fridge.w, { ...fridge.o, appliances: [{ type: "fridge" }] })));
  });

  it("nada a medias: el plan no toca el mundo, y si algo falla no queda ni el costado", () => {
    const { w, o } = kitchen({ sink: 1100, gas: 1900 });
    const all = { ...o, appliances: [DW], outlets: true };
    const before = JSON.stringify(w);
    expect(panelOf(planKitchen(w, all))).toBeDefined();
    expect(JSON.stringify(w)).toBe(before);
    // El lavavajillas no se puede colocar después de los muebles: no queda ni el costado, ni los muebles, ni las tomas.
    const real = APPLIANCES.dishwasher.depth;
    APPLIANCES.dishwasher.depth = 100;
    try { expect(() => buildKitchen(w, all)).toThrow(/al menos 200 mm/); } finally { APPLIANCES.dishwasher.depth = real; }
    expect(JSON.stringify(w)).toBe(before);
    // Cuando sale, el costado es uno de los muebles devueltos, en su sitio de izquierda a derecha.
    const { items } = buildKitchen(w, all);
    expect(items.map((i) => i.id).slice(0, 3)).toEqual(["costado-de-remate", "bajo-lavaplatos", "bajo-estufa"]);
    expect(items.find((i) => i.id === "costado-de-remate")).toMatchObject({ kind: "cabinet", wall: "north", offset: 82, elevation: 0, params: { width: 18, height: 900, depth: 618, panelOnly: true } });
  });

  it("despiece, precio, armado y dibujo del costado: un solo tablero con sus escuadras", async () => {
    const { w, o } = kitchen({ sink: 1100, gas: 1900 });
    buildKitchen(w, { ...o, appliances: [DW] });
    const panel = named(w, "Costado de remate"), model = itemModel(panel);
    // El tablero de 882 x 618, con el canto del frente enchapado, y el mesón corrido encima porque es el primero del tramo.
    expect(model.panels.map((p) => [p.id, p.name, p.height, p.width, p.thickness])).toEqual([["end-panel", "Costado de remate", 882, 618, 18], ["countertop", "Mesón corrido", 3918, 638, 18]]);
    expect(model.hardware.map((h) => [h.name, h.qty])).toEqual([["Escuadra metálica de 40 mm", 2], ["Tornillo 3,5 x 16 mm para las escuadras", 4], ["Tornillo 4 x 30 mm para fijar el mesón al costado", 2], ["Silicona sanitaria para el calado del lavaplatos (tubo)", 1]]);
    const rows = buildCutlist(model).rows;
    expect(rows[0]).toMatchObject({ name: "Costado de remate", qty: 1, height: 882, width: 618, thickness: 18, edges: "1L", edgeBandMeters: 0.88 });
    expect(validateFurniture(model)).toEqual([]);
    expect(computeJoints(model).fastenings.filter((f) => f.kind === "structural")).toEqual([]);
    // El mesón de 3918 no sale de un tablero, como dice la nota de la cocina; el costado sí.
    expect(buildCutPlan(model).oversize.map((p) => p.name)).toEqual(["Mesón corrido"]);
    expect(cutSheetHtml(model, panel.name)).toContain("Costado de remate");
    // Sin el mesón encima, el mismo tablero de 882.
    const under = generateCabinet({ width: 18, height: 900, depth: 618, panelOnly: true, underCountertop: true });
    expect(under.panels.map((p) => [p.name, p.height, p.width])).toEqual([["Costado de remate", 882, 618]]);
    // Entra al precio, con sus escuadras.
    const quote = await quoteWorld(w, [new StaticCatalogProvider(catalog)], [panel.id]);
    expect(quote.lines.find((l) => l.description === "Escuadra metálica de 40 mm")).toMatchObject({ qty: 2, missing: false });
    expect(quote.subtotal).toBeGreaterThan(0);
    expect(mergedModel(w).panels.some((p) => p.name === "Costado de remate · Costado de remate")).toBe(true);
    // El manual dice en un paso cómo se fija, en los tres niveles.
    for (const level of ["guided", "normal", "expert"] as const) {
      const plan = buildAssemblyPlan(model, level);
      const step = plan.steps.find((s) => s.partIds.includes("end-panel"))!;
      expect(step.hardware).toEqual(expect.arrayContaining([{ name: "Escuadra metálica de 40 mm", qty: 2 }]));
      // Las escuadras, sus tornillos, los del mesón y la silicona del calado del lavaplatos.
      expect(plan.steps.flatMap((s) => s.hardware).reduce((n, h) => n + h.qty, 0)).toBe(9);
    }
    const normal = buildAssemblyPlan(model, "normal");
    expect(normal.steps[0]).toMatchObject({ title: "Fija el costado de remate", text: "Atornilla dos escuadras abajo, por la cara que da al aparato. Pon el costado de pie contra el muro, a ras de los frentes de los bajos, y fija las escuadras al piso." });
    expect(buildAssemblyPlan(model, "guided").steps[0].actions).toContain("Marca los agujeros de las escuadras en el piso, perfora, mete los chazos y atornilla.");
    expect(assemblyHtml(model, panel.name)).toContain("Fija el costado de remate");
    // En el 3D y en lo que lee la IA.
    const gltf = JSON.parse(exportGltf(w)) as { nodes: { name?: string }[] };
    expect(gltf.nodes.some((n) => /Costado de remate/.test(n.name ?? ""))).toBe(true);
    expect(describeWorld(w)).toContain("- Costado de remate (id: costado-de-remate): 18 x 900 x 618, en muro norte de 82 a 100; costado de remate: un solo tablero de pie, sin caja ni puertas");
  });

  it("es un solo tablero: no acepta partes de caja ni otro ancho, y se quita como cualquier mueble", () => {
    expect(() => generateCabinet({ width: 600, height: 900, depth: 618, panelOnly: true })).toThrow("Un costado de remate es un solo tablero: mide 18 mm de ancho, lo que mide el tablero. Pediste 600.");
    expect(() => generateCabinet({ width: 18, height: 900, depth: 618, panelOnly: true, doors: 1 })).toThrow("Un costado de remate es un solo tablero: no lleva puertas, cajones, repisas, divisiones, barra ni zócalo.");
    const { w, o } = kitchen({ sink: 1100, gas: 1900 });
    buildKitchen(w, { ...o, appliances: [DW] });
    const panel = named(w, "Costado de remate"), sel: Selection = { kind: "item", itemId: panel.id };
    const before = JSON.stringify(w);
    expect(runCommand(w, sel, "2 puertas")).toMatchObject({ ok: false, message: "Costado de remate es un solo tablero: no lleva puertas, cajones, repisas, divisiones, barra ni zócalo. Puedes moverlo, cambiarle el alto o quitarlo." });
    expect(runCommand(w, sel, "agrega una repisa").ok).toBe(false);
    expect(runCommand(w, sel, "ensancha 10 cm")).toMatchObject({ ok: false, message: expect.stringContaining("Un costado de remate es un solo tablero: mide 18 mm de ancho") });
    expect(JSON.stringify(w)).toBe(before);
    expect(runCommand(w, sel, "quítalo")).toMatchObject({ ok: true, message: "Costado de remate quitado." });
    expect(w.items.some((i) => i.params.panelOnly)).toBe(false);
  });

  it("las frases de siempre lo dan solas: no hace falta nombrar el costado", () => {
    // Frase → la fila de izquierda a derecha, con el lavaplatos a 1,1 m.
    const table: [string, string][] = [
      ["cocina de 1,6 m con lavavajillas", "Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800"],
      ["cocina de 1,6 m con lavavajillas de 45 cm", "Costado 18 · Lavavajillas 450 · Bajo lavaplatos 800"],
      ["cocina de 1,6 m con lavavajillas y tomas", "Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800"],
      ["cocina de 1,6 m con lavavajillas sin altos", "Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800"],
      ["cocina de 1,6 m con lavavajillas y costado de remate", "Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800"],
      ["cocina de 1,6 m con lavaplatos eléctrico", "Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800"],
    ];
    for (const [phrase, line] of table) {
      const { w, north } = kitchen({ sink: 1100 });
      const r = runCommand(w, north, phrase);
      expect(r.ok, phrase).toBe(true);
      expect(r.message, phrase).toContain(`De izquierda a derecha: ${line}.`);
      expect(r.message, phrase).toContain(NOTE);
      expect(w.items.filter((i) => i.params.panelOnly).map((i) => i.offset), phrase).toEqual([line.includes("450") ? 232 : 82]);
    }
    // Sin lavavajillas, la cocina de siempre, sin costado.
    const { w, north } = kitchen({ sink: 1100 });
    expect(runCommand(w, north, "cocina de 1,6 m").message).toContain("Bajos: Bajo 1 700 · Bajo lavaplatos 800.");
    expect(w.items.some((i) => i.params.panelOnly)).toBe(false);
  });

  it("\"costado de remate\" fuera de la cocina responde lo de siempre", () => {
    const { w, room, north } = kitchen();
    const r = runCommand(w, north, "costado de remate");
    expect(r.ok).toBe(false);
    expect(w.items).toEqual([]);
    expect(runCommand(w, { kind: "room", roomId: room.id }, "costado de remate").ok).toBe(false);
    // Una toma cerca no cambia nada de esto.
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 300, height: 300 });
    expect(runCommand(w, north, "costado de remate").message).toBe(r.message);
  });
});
