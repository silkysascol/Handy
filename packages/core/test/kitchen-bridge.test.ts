import { describe, expect, it } from "vitest";
import {
  addBlock, addFixture, addOpening, addPoint, addRoom, APPLIANCES, buildKitchen, checkWorld, createWorld, describeKitchen, itemBox, itemModel, mergedModel, overlaps, placeCabinet, planKitchen, runCommand,
  type KitchenApplianceOption, type KitchenOptions, type KitchenPlan, type Selection, type World,
} from "../src/index.js";

/** Cuarto "Cocina" con el muro norte libre, y las opciones de la orden sobre ese muro. */
function kitchen(width = 4000, height = 2400) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width, depth: 3000, height });
  return { w, room, o: { roomId: room.id, wall: "north" } as KitchenOptions, north: { kind: "wall", roomId: room.id, wall: "north" } as Selection };
}
/** El cuarto de referencia: punto de lavaplatos a 1,2 m y punto de gas a 2,9 m de la izquierda. */
function reference() {
  const k = kitchen();
  addFixture(k.w, k.room.id, "lavaplatos", "north", 1200);
  addFixture(k.w, k.room.id, "estufa", "north", 2900);
  return k;
}
const FRIDGE: KitchenApplianceOption[] = [{ type: "fridge" }];
const NAME = "Puente nevera";
const NOTE = (at: number) => `Puente nevera: queda a ${at} mm del piso, con 50 mm de aire sobre la nevera. Mide la tuya antes de cortar: si es más alta, deshaz y pide la cocina con "nevera de 185 cm de alto" o "sin puente".`;
/** Una nevera que ya estaba en el muro norte. */
const fridge = (w: World, offset: number, width = 700, height = 1750, name?: string) => placeCabinet(w, { roomId: "cocina", wall: "north", offset, name, params: { width, height, depth: 700 }, appliance: { type: "fridge" } });
/** Los puentes del plan: arranque, ancho, altura sobre el piso y alto. */
const spans = (plan: KitchenPlan) => plan.modules.filter((m) => m.name === NAME).map((m) => [m.offset, m.params.width, m.elevation, m.params.height]);
/** Lo que dice el puente cuando es el único alto: la nota de que no hubo tramo para altos habla del resto del muro. */
const ONLY = "Puente nevera: es el único alto. En el resto del muro no cupieron otros.";
const bridgeNotes = (plan: KitchenPlan) => plan.notes.filter((n) => n.startsWith(`${NAME}: `));
const uppers = (w: World) => w.items.filter((i) => i.elevation === 1500).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
/** Avisos con los que el puente nunca debe nacer. */
const born = (w: World) => checkWorld(w).filter((i) => /^(point-covered|items-overlap|blocks-window|blocks-door|hits-block)$/.test(i.code) && (w.items.some((x) => x.name === NAME && x.id === i.itemId) || i.message.includes(NAME)));
/** El plan sin sus puentes ni sus notas: lo que debe salir con `bridge: false`. */
const without = (plan: KitchenPlan): KitchenPlan => ({ ...plan, modules: plan.modules.filter((m) => m.name !== NAME), notes: plan.notes.filter((n) => !n.startsWith(`${NAME}: `)) });

describe("mueble puente sobre la nevera", () => {
  it("escenario de referencia: llena el hueco de la nevera, a 1800 del piso, con dos puertas y sin repisas", () => {
    const { w, room, north } = kitchen();
    runCommand(w, north, "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, north, "punto de gas a 2,9 m de la izquierda");
    const r = runCommand(w, north, "cocina con nevera, lavavajillas y horno");
    expect(r.ok, r.message).toBe(true);
    // Lo de siempre: la nevera con sus 25 mm de aire y los cuatro altos, con sus nombres de hoy.
    expect(w.items.find((i) => i.name === "Nevera")).toMatchObject({ offset: 25, params: { width: 700, height: 1750 } });
    expect(uppers(w)).toEqual([["Alto 1", 750, 600], ["Alto 2", 1350, 625], ["Alto 3", 1975, 625], ["Alto 4", 3200, 800]]);
    // Y el puente: todo el hueco, 50 mm sobre la nevera, hasta la tapa de los altos, con su fondo.
    const bridge = w.items.find((i) => i.name === NAME)!;
    expect(bridge).toMatchObject({ kind: "cabinet", wall: "north", offset: 0, elevation: 1800, params: { width: 750, height: 400, depth: 350, doors: 2, shelves: 0, joinery: "minifix" } });
    expect(bridge.elevation + bridge.params.height).toBe(2200);
    expect(w.items.filter((i) => i.name === NAME)).toHaveLength(1);
    // Queda sobre la nevera y sin tocarla.
    const top = itemBox(room, w.items.find((i) => i.name === "Nevera")!), box = itemBox(room, bridge);
    expect(box.min[1] - top.max[1]).toBe(50);
    expect(overlaps(box, top, 0)).toBe(false);
    expect([box.min[0], box.max[0]]).toEqual([0, 750]);
    // Se fabrica como cualquier alto: dos puertas, sin repisa, y entra al despiece.
    const panels = itemModel(bridge).panels;
    expect(panels.find((p) => p.id === "door")).toMatchObject({ qty: 2, width: 372, height: 396 });
    expect(panels.some((p) => p.id === "shelf" || p.id === "divider")).toBe(false);
    expect(mergedModel(w).panels.filter((p) => p.name.startsWith("Puente nevera · ")).length).toBeGreaterThan(4);
    // Se dice entre los altos, en su sitio, y con su nota.
    expect(r.message).toContain("4 bajo(s) con mesón corrido, 3 electrodoméstico(s) y 5 alto(s).");
    expect(r.message).toContain("Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.");
    expect(r.message).toContain(NOTE(1800));
    expect(born(w)).toEqual([]);
  });

  it("es un módulo del plan con rol de alto, sin número, y no mueve nada: sin él, el plan es el mismo", () => {
    const { w, o } = reference();
    const all = { ...o, appliances: [{ type: "fridge" }, { type: "dishwasher" }, { type: "oven" }] as KitchenApplianceOption[] };
    const plan = planKitchen(w, all), off = planKitchen(w, { ...all, bridge: false });
    expect(plan.modules.find((m) => m.name === NAME)).toEqual({ name: NAME, role: "upper", offset: 0, elevation: 1800, params: { width: 750, height: 400, depth: 350, doors: 2, shelves: 0, joinery: "minifix" } });
    // Va con los altos, de izquierda a derecha, y los "Alto n" conservan su número.
    expect(plan.modules.filter((m) => m.role === "upper").map((m) => m.name)).toEqual([NAME, "Alto 1", "Alto 2", "Alto 3", "Alto 4"]);
    expect(bridgeNotes(plan)).toEqual([NOTE(1800)]);
    // Con `bridge: false` no hay puente ni nota, y lo demás es idéntico: módulos, aparatos, tomas, lo que no cupo y notas.
    expect(off.modules.some((m) => m.name === NAME)).toBe(false);
    expect(off.notes.join(" ")).not.toMatch(/[Pp]uente/);
    expect(without(plan)).toEqual(off);
    expect(planKitchen(w, { ...all, bridge: true })).toEqual(plan);
    // También con tomas, a la derecha, con otro ancho y sin electrodomésticos.
    for (const extra of [{ outlets: true }, { appliances: [{ type: "fridge", side: "right" }] }, { appliances: [{ type: "fridge", width: 800 }], length: 3000 }, { appliances: [] }] as Partial<KitchenOptions>[]) {
      const on = planKitchen(w, { ...all, ...extra });
      expect(without(on), JSON.stringify(extra)).toEqual(planKitchen(w, { ...all, ...extra, bridge: false }));
    }
    // Sin nevera no hay nada que puentear.
    expect(spans(planKitchen(w, o))).toEqual([]);
    expect(bridgeNotes(planKitchen(w, { ...o, appliances: [{ type: "oven" }] }))).toEqual([]);
  });

  it("sigue a la nevera a la derecha y toma el ancho de su hueco", () => {
    // A la derecha: el hueco va de 3250 a 4000.
    const right = kitchen();
    const a = buildKitchen(right.w, { ...right.o, appliances: [{ type: "fridge", side: "right" }] });
    expect(right.w.items.find((i) => i.name === "Nevera")!.offset).toBe(3275);
    expect(spans(a.plan)).toEqual([[3250, 750, 1800, 400]]);
    expect(describeKitchen(a.plan)[2]).toBe("Altos: Alto 1 662 · Alto 2 662 · Alto 3 662 · Alto 4 664 · Alto 5 600 · Puente nevera 750.");
    expect(born(right.w)).toEqual([]);
    // Nevera de 800: hueco de 850, y el alto vecino arranca donde termina el puente.
    const wide = kitchen();
    const b = buildKitchen(wide.w, { ...wide.o, appliances: [{ type: "fridge", width: 800 }] });
    expect(spans(b.plan)).toEqual([[0, 850, 1800, 400]]);
    expect(b.plan.modules.find((m) => m.name === NAME)!.params.doors).toBe(2);
    expect(uppers(wide.w)[0]).toEqual(["Alto 1", 850, 600]);
    // La más angosta que se puede pedir: hueco de 550, que ya pasa de 500 y lleva dos puertas.
    expect(planKitchen(kitchen().w, { roomId: "cocina", wall: "north", appliances: [{ type: "fridge", width: 500 }] }).modules.find((m) => m.name === NAME)).toMatchObject({ offset: 0, params: { width: 550, doors: 2 } });
  });

  it("con el alto real de la nevera el puente se acomoda, y si no le quedan 300 mm no se pone y lo dice", () => {
    // 1850 de alto: el puente queda de 300, a 1900 del piso.
    const tall = kitchen();
    const a = buildKitchen(tall.w, { ...tall.o, appliances: [{ type: "fridge", height: 1850 }] });
    expect(tall.w.items.find((i) => i.name === "Nevera")!.params).toEqual({ width: 700, height: 1850, depth: 700 });
    expect(a.plan.appliances[0].params.height).toBe(1850);
    expect(spans(a.plan)).toEqual([[0, 750, 1900, 300]]);
    expect(bridgeNotes(a.plan)).toEqual(["Puente nevera: queda a 1900 mm del piso, con 50 mm de aire sobre la nevera de 1850 mm. Mide la tuya antes de cortar."]);
    // 1900 de alto: quedarían 250. No se pone, y la cocina es la misma.
    const taller = kitchen();
    const b = buildKitchen(taller.w, { ...taller.o, appliances: [{ type: "fridge", height: 1900 }] });
    expect(taller.w.items.find((i) => i.name === "Nevera")!.params.height).toBe(1900);
    expect(spans(b.plan)).toEqual([]);
    expect(bridgeNotes(b.plan)).toEqual(["Puente nevera: sin poner. La nevera llega a 1900 mm del piso y encima no quedan los 300 mm que pide el mueble."]);
    expect(taller.w.items.some((i) => i.name === NAME)).toBe(false);
    expect(without(b.plan)).toEqual(planKitchen(kitchen().w, { ...taller.o, appliances: [{ type: "fridge", height: 1900 }], bridge: false }));
    // Una nevera baja deja un puente más alto: de 1450 a 2200.
    expect(spans(planKitchen(kitchen().w, { ...tall.o, appliances: [{ type: "fridge", height: 1400 }] }))).toEqual([[0, 750, 1450, 750]]);
    // Sin `height` sale como hoy, de 1750; pedir 1750 solo cambia la frase de la nota.
    const usual = planKitchen(kitchen().w, { ...tall.o, appliances: FRIDGE }), asked = planKitchen(kitchen().w, { ...tall.o, appliances: [{ type: "fridge", height: 1750 }] });
    expect(usual.appliances[0].params.height).toBe(1750);
    expect(without(asked)).toEqual(without(usual));
    expect(spans(asked)).toEqual(spans(usual));
    // En los demás aparatos el alto no se usa.
    const { w, o } = reference();
    const other = planKitchen(w, { ...o, appliances: [{ type: "dishwasher", height: 2000 }, { type: "oven", height: 5 }] });
    expect(other).toEqual(planKitchen(w, { ...o, appliances: [{ type: "dishwasher" }, { type: "oven" }] }));
  });

  it("un alto fuera de rango detiene la orden antes de colocar nada, como el ancho", () => {
    const { w, o } = reference();
    const before = JSON.stringify(w);
    expect(() => buildKitchen(w, { ...o, appliances: [{ type: "fridge", height: 1399 }] })).toThrow("Nevera: el alto va de 1400 a 2100 mm; pediste 1399.");
    expect(() => buildKitchen(w, { ...o, appliances: [{ type: "fridge", height: 2101 }] })).toThrow("Nevera: el alto va de 1400 a 2100 mm; pediste 2101.");
    expect(() => planKitchen(w, { ...o, bridge: false, appliances: [{ type: "fridge", height: 900 }] })).toThrow("Nevera: el alto va de 1400 a 2100 mm; pediste 900.");
    expect(() => planKitchen(w, { ...o, appliances: [{ type: "fridge", height: NaN }] })).toThrow("Nevera: el alto va de 1400 a 2100 mm; pediste NaN.");
    expect(JSON.stringify(w)).toBe(before);
    for (const height of [1400, 2100]) expect(planKitchen(w, { ...o, appliances: [{ type: "fridge", height }] }).appliances[0].params.height).toBe(height);
    // Las medidas son milímetros enteros: un alto con decimales se redondea.
    const round = planKitchen(w, { ...o, appliances: [{ type: "fridge", height: 1849.6 }] });
    expect([round.appliances[0].params.height, spans(round)]).toEqual([1850, [[0, 750, 1900, 300]]]);
  });

  it("lo que mira el alto de la nevera usa el alto real: el cuarto, el tramo libre, el interruptor y el hueco de los altos", () => {
    // El cuarto: una nevera de 2100 no entra en un cuarto de 2050.
    const low = kitchen(4000, 2050);
    expect(planKitchen(low.w, { ...low.o, appliances: [{ type: "fridge", height: 2100 }] }).skipped).toEqual([{ type: "fridge", reason: "Nevera: sin colocar. Mide 2100 mm de alto y el cuarto 2050." }]);
    expect(planKitchen(low.w, { ...low.o, appliances: [{ type: "fridge", height: 2000 }] }).skipped).toEqual([]);
    // El tramo libre: bajo una ventana alta, a 1800 del piso, cabe la de 1750 y no la de 1850, que va a la otra punta.
    const win = kitchen();
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 100, width: 500, height: 300, sill: 1800 });
    expect(planKitchen(win.w, { ...win.o, appliances: FRIDGE }).appliances[0].offset).toBe(25);
    const moved = planKitchen(win.w, { ...win.o, appliances: [{ type: "fridge", height: 1850 }] });
    expect(moved.appliances[0].offset).toBe(3275);
    expect(moved.notes).toContain("Nevera: a la izquierda, estorba una ventana, una puerta u otro mueble. Va a la derecha.");
    // El interruptor: a 1,9 m del piso queda libre sobre la nevera de 1750 y tapado por la de 1900.
    const sw = kitchen();
    addPoint(sw.w, sw.room.id, { kind: "switch", wall: "north", offset: 300, height: 1900 });
    expect(planKitchen(sw.w, { ...sw.o, appliances: FRIDGE }).appliances[0].offset).toBe(25);
    const away = planKitchen(sw.w, { ...sw.o, appliances: [{ type: "fridge", height: 1900 }] });
    expect(away.appliances[0].offset).toBe(3275);
    expect(away.notes).toContain("Nevera: a la izquierda, taparía un interruptor. Va a la derecha.");
    // El hueco de los altos: una nevera de 1400 les sigue dejando su hueco, pero no llega a ellos, así que el alto vecino conserva sus dos puertas.
    const short = kitchen();
    buildKitchen(short.w, { ...short.o, appliances: [{ type: "fridge", height: 1400 }] });
    expect(uppers(short.w)[0]).toEqual(["Alto 1", 750, 650]);
    expect(short.w.items.find((i) => i.name === "Alto 1")!.params.doors).toBe(2);
    expect(checkWorld(short.w).filter((i) => i.code === "items-overlap")).toEqual([]);
    // Con la de 1750, que sí llega, ese alto baja a 600 y a una puerta que abre hacia el otro lado.
    const usual = kitchen();
    buildKitchen(usual.w, { ...usual.o, appliances: FRIDGE });
    expect(uppers(usual.w)[0]).toEqual(["Alto 1", 750, 600]);
    expect(usual.w.items.find((i) => i.name === "Alto 1")!.params).toMatchObject({ doors: 1, hingeSide: "right" });
  });

  it("una nevera que ya estaba lleva puente a su ancho: en medio de la fila y en la punta, donde queda fuera de la fila", () => {
    // En medio: entre los altos, en su sitio. Los altos son los de hoy, con sus números.
    const middle = () => { const k = kitchen(); addFixture(k.w, k.room.id, "lavaplatos", "north", 800); addFixture(k.w, k.room.id, "estufa", "north", 3300); fridge(k.w, 1800); return k; };
    const mid = middle();
    const a = buildKitchen(mid.w, mid.o);
    expect(a.plan.modules.filter((m) => m.role === "upper").map((m) => [m.name, m.offset, m.params.width])).toEqual([["Alto 1", 0, 600], ["Alto 2", 600, 600], ["Alto 3", 1200, 600], [NAME, 1800, 700], ["Alto 4", 2500, 500], ["Alto 5", 3600, 400]]);
    expect(spans(a.plan)).toEqual([[1800, 700, 1800, 400]]);
    // Para una que ya estaba basta decir a qué altura queda, con su nombre.
    expect(bridgeNotes(a.plan)).toEqual(["Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre Nevera."]);
    expect(without(a.plan)).toEqual(planKitchen(middle().w, { ...mid.o, bridge: false }));
    expect(born(mid.w)).toEqual([]);
    // En la punta izquierda: la fila arranca después de ella, y el puente va sobre ella, fuera de la fila.
    const left = kitchen();
    fridge(left.w, 0);
    const b = buildKitchen(left.w, left.o);
    expect([b.plan.from, b.plan.length, b.plan.appliances]).toEqual([700, 3300, []]);
    expect(spans(b.plan)).toEqual([[0, 700, 1800, 400]]);
    expect(describeKitchen(b.plan)[2].startsWith("Altos: Puente nevera 700 · Alto 1 ")).toBe(true);
    expect(born(left.w)).toEqual([]);
    // En la punta derecha, igual, y va al final de la lista.
    const right = kitchen();
    fridge(right.w, 3300);
    const c = planKitchen(right.w, right.o);
    expect([c.from, c.length]).toEqual([0, 3300]);
    expect(spans(c)).toEqual([[3300, 700, 1800, 400]]);
    expect(c.modules[c.modules.length - 1].name).toBe(NAME);
    // Pedir la nevera cuando ya está no pone otra, y el puente sigue saliendo sobre la que estaba.
    const again = planKitchen(right.w, { ...right.o, appliances: FRIDGE });
    expect(again.skipped).toEqual([{ type: "fridge", reason: "Nevera: ya está en este muro. Queda en su sitio." }]);
    expect(spans(again)).toEqual([[3300, 700, 1800, 400]]);
    // Una nevera que no toca la fila no cuenta: aquí la cocina solo llega hasta 2 m.
    expect(spans(planKitchen(right.w, { ...right.o, length: 2000 }))).toEqual([]);
  });

  it("se mide con la nevera que ya estaba: su alto, su ancho y sus puertas", () => {
    // De 1,5 m de alto: el puente baja hasta 1550.
    const low = kitchen();
    fridge(low.w, 1800, 700, 1500);
    expect(spans(planKitchen(low.w, low.o))).toEqual([[1800, 700, 1550, 650]]);
    // Una nevera pequeña, bajo el mesón, no lleva puente: sobre ella van los altos de siempre.
    const under = kitchen();
    placeCabinet(under.w, { roomId: "cocina", wall: "north", offset: 1800, params: { width: 600, height: 850, depth: 600 }, appliance: { type: "fridge" } });
    const u = planKitchen(under.w, under.o);
    expect([spans(u), bridgeNotes(u)]).toEqual([[], []]);
    expect(u.modules.filter((m) => m.role === "upper")).toHaveLength(5);
    // De 2 m de alto: no caben los 300 mm, y la nota la nombra.
    const high = kitchen();
    fridge(high.w, 1800, 700, 2000, "Nevecón");
    const h = planKitchen(high.w, high.o);
    expect(spans(h)).toEqual([]);
    expect(bridgeNotes(h)).toEqual(["Puente nevera: sin poner. Nevecón llega a 2000 mm del piso y encima no quedan los 300 mm que pide el mueble."]);
    // Hasta 500 de ancho, una puerta; más ancho, dos.
    const slim = kitchen();
    fridge(slim.w, 1800, 500);
    expect(planKitchen(slim.w, slim.o).modules.find((m) => m.name === NAME)!.params).toEqual({ width: 500, height: 400, depth: 350, doors: 1, shelves: 0, joinery: "minifix" });
    const next = kitchen();
    fridge(next.w, 1800, 501);
    expect(planKitchen(next.w, next.o).modules.find((m) => m.name === NAME)!.params.doors).toBe(2);
    // Muy ancha: una división y cuatro puertas, para que ninguna pase de 600.
    const side = kitchen();
    fridge(side.w, 1500, 1300);
    const built = buildKitchen(side.w, side.o);
    expect(built.plan.modules.find((m) => m.name === NAME)!.params).toEqual({ width: 1300, height: 400, depth: 350, doors: 4, dividers: 1, shelves: 0, joinery: "minifix" });
    expect(checkWorld(side.w).filter((i) => /door-too-wide|shelf-sag/.test(i.code))).toEqual([]);
    // Dos neveras iguales, cada una con su puente; la frase, que sería la misma, se dice una vez.
    const two = kitchen();
    fridge(two.w, 0);
    fridge(two.w, 3300);
    const both = buildKitchen(two.w, two.o);
    expect(spans(both.plan)).toEqual([[0, 700, 1800, 400], [3300, 700, 1800, 400]]);
    expect(bridgeNotes(both.plan)).toEqual(["Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre Nevera."]);
    expect(two.w.items.filter((i) => i.name === NAME).map((i) => i.id)).toEqual(["puente-nevera", "puente-nevera-2"]);
  });

  it("no se pone donde estorba una ventana, una puerta, una columna u otro mueble, y dice por qué", () => {
    // Ventana alta sobre la nevera: la nevera cabe debajo, el puente no.
    const win = kitchen();
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 100, width: 500, height: 300, sill: 1850 });
    const a = buildKitchen(win.w, { ...win.o, appliances: FRIDGE });
    expect(win.w.items.find((i) => i.name === "Nevera")!.offset).toBe(25);
    expect([spans(a.plan), bridgeNotes(a.plan)]).toEqual([[], ["Puente nevera: sin poner. Sobre la nevera, taparía una ventana."]]);
    expect(checkWorld(win.w).filter((i) => i.code === "blocks-window")).toEqual([]);
    const twin = kitchen();
    addOpening(twin.w, twin.room.id, { wall: "north", type: "window", offset: 100, width: 500, height: 300, sill: 1850 });
    expect(without(a.plan)).toEqual(planKitchen(twin.w, { ...twin.o, appliances: FRIDGE, bridge: false }));
    // Una ventana por encima de los altos no estorba.
    const over = kitchen();
    addOpening(over.w, over.room.id, { wall: "north", type: "window", offset: 100, width: 500, height: 150, sill: 2200 });
    expect(spans(planKitchen(over.w, { ...over.o, appliances: FRIDGE }))).toEqual([[0, 750, 1800, 400]]);
    // Puerta del muro vecino pegada a la esquina, con la nevera que ya estaba delante: el puente la taparía por arriba. La puerta abre hacia afuera:
    // si abriera hacia la cocina, la fila no entraría en su barrido y la nevera quedaría fuera de ella, sin puente que ensayar.
    const door = kitchen();
    fridge(door.w, 0);
    addOpening(door.w, door.room.id, { wall: "west", type: "door", offset: 2100, width: 900, height: 2050, swing: "out" });
    const b = buildKitchen(door.w, door.o);
    expect([spans(b.plan), bridgeNotes(b.plan)]).toEqual([[], ["Puente nevera: sin poner. Sobre Nevera, taparía una puerta."]]);
    // Otro mueble: una repisa que ya estaba sobre la nevera.
    const shelf = kitchen();
    fridge(shelf.w, 1800);
    placeCabinet(shelf.w, { roomId: "cocina", wall: "north", offset: 1800, elevation: 1900, name: "Repisa", params: { width: 700, height: 200, depth: 250 } });
    const c = buildKitchen(shelf.w, shelf.o);
    expect([spans(c.plan), bridgeNotes(c.plan)]).toEqual([[], ["Puente nevera: sin poner. Sobre Nevera, ya hay otro mueble."]]);
    expect(checkWorld(shelf.w).filter((i) => i.code === "items-overlap")).toEqual([]);
    // Una columna pegada al muro, que la nevera que ya estaba pisaba.
    const col = kitchen();
    fridge(col.w, 1800);
    addBlock(col.w, col.room.id, { x: 2000, z: 0, width: 100, depth: 100 });
    const d = planKitchen(col.w, col.o);
    expect([spans(d), bridgeNotes(d)]).toEqual([[], ["Puente nevera: sin poner. Sobre Nevera, hay una columna."]]);
  });

  it("no tapa un punto del muro: con la misma regla del aviso, no se pone y dice cuál", () => {
    // Una toma de TV a 2 m del piso, detrás de donde iría el puente.
    const tv = kitchen();
    addPoint(tv.w, tv.room.id, { kind: "data", name: "Toma de TV", wall: "north", offset: 400, height: 2000 });
    const a = buildKitchen(tv.w, { ...tv.o, appliances: FRIDGE });
    expect(tv.w.items.find((i) => i.name === "Nevera")!.offset).toBe(25);
    expect([spans(a.plan), bridgeNotes(a.plan)]).toEqual([[], ["Puente nevera: sin poner. Sobre la nevera, taparía toma de tv."]]);
    expect(checkWorld(tv.w).filter((i) => i.code === "point-covered")).toEqual([]);
    // Con los márgenes del aviso: 60 mm por debajo y 40 a los lados. A 1740 del piso o a 790 de la izquierda queda fuera.
    for (const [offset, height, fits] of [[400, 1741, false], [400, 1740, true], [789, 2000, false], [790, 2000, true]] as [number, number, boolean][]) {
      const k = kitchen();
      addPoint(k.w, k.room.id, { kind: "outlet", wall: "north", offset, height });
      const { plan } = buildKitchen(k.w, { ...k.o, appliances: FRIDGE });
      expect(spans(plan).length === 1, `toma a ${offset} y ${height}`).toBe(fits);
      expect(born(k.w), `toma a ${offset} y ${height}`).toEqual([]);
    }
    // La toma de la nevera, a 1,2 m, queda debajo: no la tapa, y el puente solo avisa de no perforar en su vertical.
    const own = kitchen();
    addPoint(own.w, own.room.id, { kind: "outlet", wall: "north", offset: 375, height: 1200 });
    const b = buildKitchen(own.w, { ...own.o, appliances: FRIDGE });
    expect(spans(b.plan)).toEqual([[0, 750, 1800, 400]]);
    expect(checkWorld(own.w).filter((i) => i.itemId === "puente-nevera").map((i) => i.code)).toEqual(["drill-band", "motion-collision"]);
    // Un punto de gas alto quedaría encerrado tras las puertas: tampoco se pone.
    const gas = kitchen();
    fridge(gas.w, 1800);
    addPoint(gas.w, gas.room.id, { kind: "gas", wall: "north", offset: 2150, height: 1900 });
    const c = buildKitchen(gas.w, gas.o);
    expect([spans(c.plan), bridgeNotes(c.plan)]).toEqual([[], ["Puente nevera: sin poner. Sobre Nevera, encerraría un punto de gas."]]);
    expect(checkWorld(gas.w).filter((i) => i.code === "gas-enclosed")).toEqual([]);
  });

  it("solo cuenta cuando la cocina lleva altos y caben en el cuarto", () => {
    // Cuarto de 2150: sin altos y sin puente, con la nota de hoy y ninguna más.
    const low = kitchen(4000, 2150);
    const a = buildKitchen(low.w, { ...low.o, appliances: FRIDGE });
    expect(low.w.items.some((i) => i.elevation > 0)).toBe(false);
    expect(low.w.items.some((i) => i.name === "Nevera")).toBe(true);
    expect(a.plan.notes).toContain("El cuarto mide 2150 mm de alto: no caben muebles altos a 1500 mm.");
    expect(bridgeNotes(a.plan)).toEqual([]);
    expect(a.plan).toEqual(planKitchen(kitchen(4000, 2150).w, { ...low.o, appliances: FRIDGE, bridge: false }));
    // Con 2200 justos caben los altos y el puente.
    const just = kitchen(4000, 2200);
    expect(spans(planKitchen(just.w, { ...just.o, appliances: FRIDGE }))).toEqual([[0, 750, 1800, 400]]);
    // Sin altos no hay puente, aunque se pida.
    const { w, o } = kitchen();
    for (const bridge of [undefined, true]) {
      const plan = planKitchen(w, { ...o, uppers: false, appliances: FRIDGE, bridge });
      expect([spans(plan), bridgeNotes(plan)]).toEqual([[], []]);
      expect(plan).toEqual(planKitchen(w, { ...o, uppers: false, appliances: FRIDGE, bridge: false }));
    }
    // Y con `bridge: false` la cocina con altos sale sin él.
    const off = buildKitchen(w, { ...o, appliances: FRIDGE, bridge: false });
    expect(w.items.some((i) => i.name === NAME)).toBe(false);
    expect(off.plan.notes.join(" ")).not.toContain("Puente");
    expect(uppers(w)).toHaveLength(5);
  });

  it("con tomas: las mismas tomas, la de la nevera queda debajo sin tapar, y el puente solo suma el aviso de no perforar", () => {
    const on = reference(), off = reference();
    const all = { appliances: [{ type: "fridge" }, { type: "dishwasher" }, { type: "oven" }] as KitchenApplianceOption[], outlets: true };
    const a = buildKitchen(on.w, { ...on.o, ...all }), b = buildKitchen(off.w, { ...off.o, ...all, bridge: false });
    expect(a.plan.points).toEqual(b.plan.points);
    expect(a.plan.points[0]).toEqual({ name: "Toma · nevera", offset: 375, height: 1200, for: "Nevera" });
    expect(on.room.points).toEqual(off.room.points);
    expect(spans(a.plan)).toEqual([[0, 750, 1800, 400]]);
    expect(on.w.items.filter((i) => i.name !== NAME)).toEqual(off.w.items);
    // Avisos: los mismos, más el de no perforar en la vertical de la toma de la nevera y el de la puerta junto al muro.
    const before = checkWorld(off.w).map((i) => i.message), extra = checkWorld(on.w).filter((i) => !before.includes(i.message));
    expect(extra.map((i) => [i.code, i.itemId])).toEqual([["drill-band", "puente-nevera"], ["motion-collision", "puente-nevera"]]);
    expect(extra[0].message).toMatch(/^Puente nevera se fija al muro norte sobre la vertical de toma · nevera \(a 375 mm de la izquierda\)/);
    expect(checkWorld(on.w).map((i) => i.message).filter((m) => !extra.some((i) => i.message === m))).toEqual(before);
    expect(born(on.w)).toEqual([]);
    // Si el puente es el único alto, la nota de no perforar la lleva él.
    const alone = kitchen();
    addOpening(alone.w, alone.room.id, { wall: "north", type: "window", offset: 750, width: 3250, height: 600, sill: 1300 });
    const only = planKitchen(alone.w, { ...alone.o, appliances: FRIDGE, outlets: true });
    expect(only.modules.filter((m) => m.role === "upper").map((m) => m.name)).toEqual([NAME]);
    expect(only.points.length).toBeGreaterThan(0);
    expect(only.notes).not.toContain("Al colgar los altos, no perfores en la vertical de las tomas: por ahí sube la tubería.");
    expect(bridgeNotes(only)).toEqual([NOTE(1800), ONLY, "Puente nevera: al colgarlo, no perfores en la vertical de las tomas: por ahí sube la tubería."]);
    expect(without(only)).toEqual(planKitchen(alone.w, { ...alone.o, appliances: FRIDGE, outlets: true, bridge: false }));
  });

  it("si es el único alto, lo dice: la nota de que no hubo tramo para altos es del resto del muro", () => {
    // Ventana de 800 a 4000, de 1300 a 2100: el único alto que cabe es el puente, sobre la nevera.
    const { w, room, north } = kitchen();
    addOpening(w, room.id, { wall: "north", type: "window", offset: 800, width: 3200, height: 800, sill: 1300 });
    const r = runCommand(w, north, "cocina con nevera");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toContain("y 1 alto(s).");
    expect(r.message).toContain("Altos: Puente nevera 750.");
    // La nota de siempre se queda, y el puente aclara que es el único.
    expect(r.message).toContain("No quedó tramo libre para muebles altos: una ventana u otro mueble ocupa esa altura. " + NOTE(1800) + " " + ONLY);
    // Con otros altos no lo dice, y sin puente tampoco.
    expect(bridgeNotes(planKitchen(kitchen().w, { ...kitchen().o, appliances: FRIDGE }))).toEqual([NOTE(1800)]);
    const off = kitchen();
    addOpening(off.w, off.room.id, { wall: "north", type: "window", offset: 800, width: 3200, height: 800, sill: 1300 });
    expect(planKitchen(off.w, { ...off.o, appliances: FRIDGE, bridge: false }).notes.some((n) => n.startsWith(NAME))).toBe(false);
    // Dos puentes solos: "son los únicos".
    const two = kitchen();
    fridge(two.w, 0);
    fridge(two.w, 3300);
    addOpening(two.w, two.room.id, { wall: "north", type: "window", offset: 800, width: 2400, height: 800, sill: 1300 });
    const both = planKitchen(two.w, { ...two.o });
    expect(spans(both)).toEqual([[0, 700, 1800, 400], [3300, 700, 1800, 400]]);
    expect(bridgeNotes(both).at(-1)).toBe("Puente nevera: son los únicos altos. En el resto del muro no cupieron otros.");
  });

  it("el ensayo de cada puente no arrastra el anterior: si uno no cabe, el siguiente se mira sin él", () => {
    // Dos neveras que ya estaban, una en cada punta, con una ventana alta sobre la primera. La primera no lleva puente; la segunda sí.
    const { w, room, o } = kitchen();
    addOpening(w, room.id, { wall: "north", type: "window", offset: 100, width: 500, height: 300, sill: 1900 });
    fridge(w, 0, 700, 1750, "Nevera A");
    fridge(w, 3300, 700, 1750, "Nevera B");
    const plan = planKitchen(w, o);
    expect(spans(plan)).toEqual([[3300, 700, 1800, 400]]);
    expect(bridgeNotes(plan)).toEqual(["Puente nevera: sin poner. Sobre Nevera A, taparía una ventana.", "Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre Nevera B."]);
  });

  it("el ensayo lleva los aparatos nuevos de la misma cocina: el aviso que ya daba la nevera nueva no es del puente", () => {
    // Cuarto angosto, de 1698 mm. En el muro oeste ya hay una nevera alta, frente a donde va la nueva del muro este.
    // Ya con la nevera nueva puesta le quedan 298 mm al frente: el puente, que va encima de la nueva, no cambia eso y sí se pone.
    const w = createWorld("Casa");
    const room = addRoom(w, { name: "Cocina", width: 1698, depth: 4436, height: 2400 });
    addOpening(w, room.id, { wall: "east", type: "pass", offset: 88, width: 703, height: 2004 });
    addPoint(w, room.id, { kind: "water", wall: "east", offset: 3713, height: 2244 });
    addPoint(w, room.id, { kind: "outlet", wall: "east", offset: 1317, height: 1200 });
    addPoint(w, room.id, { kind: "water", wall: "west", offset: 1581, height: 1100 });
    addPoint(w, room.id, { kind: "outlet", wall: "west", offset: 2129, height: 1931 });
    addPoint(w, room.id, { kind: "gas", wall: "west", offset: 1026, height: 700 });
    placeCabinet(w, { roomId: room.id, wall: "east", offset: 3963, gap: 50, params: { width: 396, height: 850, depth: 600 }, appliance: { type: "range" } });
    placeCabinet(w, { roomId: room.id, wall: "west", offset: 3506, params: { width: 930, height: 1959, depth: 700 }, appliance: { type: "fridge" } });
    const plan = planKitchen(w, { roomId: room.id, wall: "east", appliances: [{ type: "fridge", side: "right" }] });
    expect(plan.appliances.map((a) => [a.name, a.offset])).toEqual([["Nevera", 816]]);
    expect(spans(plan)).toEqual([[791, 750, 1800, 400]]);
    expect(bridgeNotes(plan)).toEqual([NOTE(1800)]);
  });

  it("nada a medias: el plan no toca el mundo, y si algo falla no queda ni el puente", () => {
    const { w, o } = reference();
    const all = { ...o, appliances: [{ type: "fridge" }, { type: "dishwasher" }] as KitchenApplianceOption[], outlets: true };
    const before = JSON.stringify(w);
    expect(spans(planKitchen(w, all))).toHaveLength(1);
    expect(JSON.stringify(w)).toBe(before);
    // El lavavajillas no se puede colocar después de los muebles: no quedan muebles, puente, aparatos ni tomas.
    const real = APPLIANCES.dishwasher.depth;
    APPLIANCES.dishwasher.depth = 100;
    try { expect(() => buildKitchen(w, all)).toThrow(/al menos 200 mm/); } finally { APPLIANCES.dishwasher.depth = real; }
    expect(JSON.stringify(w)).toBe(before);
    // Y cuando sale, el puente es uno de los muebles devueltos, después de los bajos.
    const { items } = buildKitchen(w, all);
    expect(items.map((i) => i.id)).toEqual(["bajo-lavaplatos", "bajo-1", "bajo-estufa", "cajonera-de-cocina", "puente-nevera", "alto-1", "alto-2", "alto-3", "alto-4", "nevera", "lavavajillas"]);
  });
});
