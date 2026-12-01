import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  addBlock, addFixture, addOpening, addRoom, APPLIANCES, assemblyHtml, buildAssemblyPlan, buildCutlist, buildKitchen, checkWorld, createWorld, describeKitchen, describeWorld, exportGltf,
  generateCabinet, itemBox, itemModel, itemTransform, localToWorld, mergedModel, overlaps, panelBox, placeCabinet, planKitchen, quoteWorld, runCommand, spanOnWall, distanceToWall, StaticCatalogProvider, validateFurniture,
  type KitchenOptions, type KitchenPlan, type PlacedItem, type Selection, type StaticCatalog, type WallSide, type World,
} from "../src/index.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog-ejemplo.json", import.meta.url), "utf8")) as StaticCatalog;

/** Cuarto "Cocina" de 3000 x 2600 x 2400 por defecto. `o` arma las opciones de la cocina en L sobre el muro norte. */
function kitchen(opts: { width?: number; depth?: number; height?: number } = {}) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width: opts.width ?? 3000, depth: opts.depth ?? 2600, height: opts.height ?? 2400 });
  const wall = (side: WallSide) => ({ kind: "wall", roomId: room.id, wall: side }) as Selection;
  const o = (extra: Partial<KitchenOptions> = {}): KitchenOptions => ({ roomId: room.id, wall: "north", corner: {}, ...extra });
  return { w, room, wall, o };
}
/** La fila del piso de un muro, de izquierda a derecha: nombre, arranque y ancho. */
const row = (w: World, wall: WallSide) => w.items.filter((i) => i.wall === wall && i.elevation === 0).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const uppers = (w: World, wall: WallSide) => w.items.filter((i) => i.wall === wall && i.elevation >= 1500).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
/** Los avisos de la L que nunca deben salir entre sus muebles. */
const NEVER = /^(items-overlap|blocks-door|blocks-window|hits-block|point-covered)$/;
const armOf = (plan: KitchenPlan, wall: WallSide) => (plan.wall === wall ? plan : plan.turn!);
/** La caja del mesón de un mueble en el mundo, si lo lleva. */
function counterBox(w: World, item: PlacedItem) {
  const room = w.rooms.find((r) => r.id === item.roomId)!, panel = itemModel(item).panels.find((p) => p.id === "countertop");
  return panel ? localToWorld(panelBox(panel)!, itemTransform(room, item)) : undefined;
}

describe("cocina en L: el esquinero y el brazo de giro", () => {
  it("escenario de referencia: el esquinero de 2000 a 3000 en el norte, el lavaplatos sobre su desagüe y la estufa del este sobre su gas, desde 650 de la esquina", () => {
    const { w, room, wall } = kitchen();
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("east"), "punto de gas a 1,2 m de la izquierda");
    const r = runCommand(w, wall("north"), "cocina en L hacia la derecha");
    expect(r.ok, r.message).toBe(true);
    // Norte, de 0 a 3000: el lavaplatos centrado en su desagüe de 1200, el resto con las reglas de siempre, y el esquinero hasta la esquina.
    expect(row(w, "north")).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 400], ["Bajo esquinero", 2000, 1000]]);
    // Este, desde 650 de la esquina: el módulo de la estufa llega a los 650 con el gas de 1200 dentro; la cajonera junto a ella y un bajo hasta el muro sur.
    expect(row(w, "east")).toEqual([["Bajo estufa", 650, 600], ["Cajonera de cocina", 1250, 675], ["Bajo 3", 1925, 675]]);
    // Altos: el norte hasta la esquina, con el alto esquinero de 700; el este arranca a 400, sin nada sobre la estufa (la campana): el primero a 1250.
    expect(uppers(w, "north")).toEqual([["Alto 1", 0, 766], ["Alto 2", 766, 766], ["Alto 3", 1532, 768], ["Alto esquinero", 2300, 700]]);
    expect(uppers(w, "east")).toEqual([["Alto 4", 1250, 675], ["Alto 5", 1925, 675]]);
    // El esquinero: una puerta con la bisagra del lado contrario a la esquina, ciego en 650 del lado de ella, una repisa con su refuerzo.
    const esq = named(w, "Bajo esquinero"), up = named(w, "Alto esquinero");
    expect(esq.params).toMatchObject({ width: 1000, height: 900, depth: 600, doors: 1, shelves: 1, plinthHeight: 100, blind: { side: "right", width: 650 }, underCountertop: true });
    expect(esq.params.hingeSide).toBeUndefined();
    expect(up.params).toMatchObject({ width: 700, height: 700, depth: 350, doors: 1, shelves: 1, blind: { side: "right", width: 400 } });
    // En el mundo: el esquinero toca el muro este y el primer módulo del este queda a 650 del muro norte.
    expect(distanceToWall(room, "east", itemBox(room, esq))).toBe(0);
    expect(distanceToWall(room, "north", itemBox(room, named(w, "Bajo estufa")))).toBe(650);
    expect(distanceToWall(room, "north", itemBox(room, named(w, "Alto 4")))).toBe(1250);
    // El mesón: el del norte, corrido de 0 a 3000 y de 638 de fondo (600 del mueble, 18 de puerta y 20 de vuelo); el del este arranca en ese canto, a 638, y llega a 2600.
    // Su fondo lo da el módulo que lo lleva, el de la estufa, que no tiene puertas: 620, como en la cocina en línea. Se tocan sin cruzarse.
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 3000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }] });
    expect(named(w, "Bajo estufa").params.countertop).toEqual({ span: 1950, lead: 12, cutouts: [{ kind: "cooktop", x: 38, y: 50, width: 542, depth: 490 }] });
    const a = counterBox(w, named(w, "Bajo 1"))!, b = counterBox(w, named(w, "Bajo estufa"))!;
    expect([a.min[0], a.max[0], a.min[2], a.max[2]]).toEqual([0, 3000, 0, 638]);
    expect([b.min[0], b.max[0], b.min[2], b.max[2]]).toEqual([2380, 3000, 638, 2600]);
    expect(overlaps(a, b)).toBe(false);
    // Nada se monta en nada, y las puertas del esquinero y del primer módulo del este no chocan entre sí.
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
    expect(checkWorld(w).filter((i) => i.code === "motion-collision" && /esquinero|Bajo estufa|Alto 4/.test(i.message))).toEqual([]);
    expect(checkWorld(w).filter((i) => /shelf-sag|door-too-wide/.test(i.code))).toEqual([]);
    // Se dice corto: una frase por brazo, de izquierda a derecha, y lo de la esquina.
    expect(r.message).toBe([
      "Cocina en L de 3000 y 2600 mm, con la esquina entre el muro norte y el muro este.",
      "Muro norte, de 0 a 3000 mm: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 400 · Bajo esquinero 1000; altos: Alto 1 766 · Alto 2 766 · Alto 3 768 · Alto esquinero 700.",
      "Muro este, de 650 a 2600 mm: Bajo estufa 600 · Cajonera de cocina 675 · Bajo 3 675; altos: Alto 4 675 · Alto 5 675.",
      "Bajo esquinero: llega hasta la esquina y queda ciego del lado del muro este. Su puerta abre hacia el cuarto.",
      "Entre el esquinero y el primer mueble del muro este quedan 50 mm: se tapan con una regleta del mismo tablero.",
      "Mesón: va en dos piezas, una por muro, unidas a tope en la esquina con herraje de unión de mesón por debajo. Si lo haces en piedra, el corte a 45° lo hace quien lo corte.",
      "Muro norte: El mesón mide 3000 mm y no sale de un tablero de 2,44 m: se hace en dos tramos con unión, o se compra postformado o en piedra por metro.",
      // Los calados, cada uno en su brazo. El de la estufa queda a 50 de la unión de la esquina: más angosto, y lo dice.
      "Muro norte: Calado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda del mesón. Antes de cortar, confírmalo con la plantilla del lavaplatos.",
      "Muro este: Calado de la estufa: 542 x 490 mm, a 50 del frente y a 50 de la punta izquierda del mesón. Es más angosto que los 560 de costumbre, porque Bajo estufa queda junto a la punta del mesón: revisa que tu estufa quepa. Es para una estufa de empotrar: antes de cortar, confírmalo con su plantilla. Si es de piso, quita ese módulo y deja el espacio.",
      "Muro este: Sobre la estufa dejé libre para la campana.",
    ].join(" "));
  });

  it("el plan dice los dos brazos: el del muro seleccionado y, en `turn`, el del muro de giro", () => {
    const { w, o } = kitchen();
    const plan = planKitchen(w, o({ corner: { side: "right" } }));
    expect(plan).toMatchObject({ wall: "north", from: 0, length: 3000, corner: { side: "right", wall: "east" }, turn: { wall: "east", from: 650, length: 1950 } });
    expect(plan.turn!.turn).toBeUndefined();
    expect(plan.modules.at(-1)).toMatchObject({ name: "Alto esquinero", role: "upper", offset: 2300 });
    expect(plan.modules.find((m) => m.name === "Bajo esquinero")).toMatchObject({ role: "base", offset: 2000 });
    // Sin `corner`, la cocina de siempre, sin brazo de giro.
    const line = planKitchen(w, { roomId: o().roomId, wall: "north" });
    expect(line.turn).toBeUndefined();
    expect(line.corner).toBeUndefined();
    expect(line.modules.some((m) => /esquinero/.test(m.name))).toBe(false);
  });

  it("a la izquierda: el muro de giro es el oeste, el esquinero arranca en 0 con la bisagra a la derecha, y el oeste llega hasta 650 de la esquina", () => {
    const { w, room, o } = kitchen();
    const { plan } = buildKitchen(w, o({ corner: { side: "left" } }));
    expect(plan.corner).toMatchObject({ side: "left", wall: "west" });
    expect(row(w, "north")[0]).toEqual(["Bajo esquinero", 0, 1000]);
    expect(named(w, "Bajo esquinero").params).toMatchObject({ doors: 1, hingeSide: "right", blind: { side: "left", width: 650 } });
    expect(named(w, "Alto esquinero")).toMatchObject({ offset: 0, params: { hingeSide: "right", blind: { side: "left", width: 400 } } });
    // El oeste se mide desde su izquierda, que es la punta sur: el brazo va de 0 a 1950 y termina a 650 del muro norte.
    expect(plan.turn).toMatchObject({ wall: "west", from: 0, length: 1950 });
    const last = w.items.filter((i) => i.wall === "west" && i.elevation === 0).sort((a, b) => b.offset - a.offset)[0];
    expect(last.offset + last.params.width).toBe(1950);
    expect(distanceToWall(room, "north", itemBox(room, last))).toBe(650);
    // Junto al esquinero, ese último módulo lleva una puerta que abre hacia el otro lado: su bisagra queda lejos de la esquina.
    expect(last.params).toMatchObject({ doors: 1 });
    expect(last.params.hingeSide).toBeUndefined();
    // De izquierda a derecha: primero el oeste, luego el norte. Los módulos se numeran en ese orden.
    expect(describeKitchen(plan).slice(0, 3)).toEqual([
      "Cocina en L de 2600 y 3000 mm, con la esquina entre el muro oeste y el muro norte.",
      "Muro oeste, de 0 a 1950 mm: Bajo 1 675 · Bajo 2 675 · Bajo 3 600; altos: Alto 1 800 · Alto 2 800 · Alto 3 600.",
      "Muro norte, de 0 a 3000 mm: Bajo esquinero 1000 · Bajo 4 666 · Bajo 5 666 · Bajo 6 668; altos: Alto esquinero 700 · Alto 4 766 · Alto 5 766 · Alto 6 768.",
    ]);
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
    expect(checkWorld(w).filter((i) => i.code === "motion-collision" && /esquinero|Bajo 3|Alto 3/.test(i.message))).toEqual([]);
  });

  it("desde los cuatro muros y hacia los dos lados: el muro de giro y su punta en la esquina, mirando cada muro desde dentro", () => {
    const expected: Record<WallSide, [WallSide, WallSide]> = { north: ["west", "east"], east: ["north", "south"], south: ["east", "west"], west: ["south", "north"] };
    for (const wall of ["north", "east", "south", "west"] as WallSide[]) for (const side of ["left", "right"] as const) {
      const { w, room } = kitchen({ width: 3600, depth: 3200 });
      const { plan } = buildKitchen(w, { roomId: room.id, wall, corner: { side } });
      const turn = expected[wall][side === "left" ? 0 : 1];
      expect(plan.corner, `${wall} ${side}`).toMatchObject({ side, wall: turn });
      const esq = named(w, "Bajo esquinero"), box = itemBox(room, esq);
      // El esquinero va contra el muro elegido y toca el de giro; el brazo de giro arranca a 650 del muro elegido.
      expect(esq.wall).toBe(wall);
      expect(distanceToWall(room, turn, box), `${wall} ${side}`).toBe(0);
      const turnBases = w.items.filter((i) => i.wall === turn && i.elevation === 0).map((i) => distanceToWall(room, wall, itemBox(room, i)));
      expect(Math.min(...turnBases), `${wall} ${side}`).toBe(650);
      const turnUps = w.items.filter((i) => i.wall === turn && i.elevation === 1500).map((i) => distanceToWall(room, wall, itemBox(room, i)));
      expect(Math.min(...turnUps), `${wall} ${side}`).toBe(400);
      // La puerta del esquinero queda del lado del cuarto: la bisagra, en el costado lejos de la esquina.
      expect(esq.params.hingeSide ?? "left").toBe(side === "right" ? "left" : "right");
      expect(checkWorld(w).filter((i) => NEVER.test(i.code) || (i.code === "motion-collision" && /esquinero/.test(i.message))), `${wall} ${side}`).toEqual([]);
    }
  });

  it("sin decir el lado: la esquina con más tramo libre en el muro de giro, y en empate la derecha", () => {
    const tie = kitchen();
    expect(planKitchen(tie.w, tie.o()).corner).toMatchObject({ side: "right", wall: "east" });
    // Una puerta a 1,5 m en el este acorta su tramo desde la esquina: gana el oeste.
    const door = kitchen();
    addOpening(door.w, door.room.id, { wall: "east", type: "door", offset: 1500, width: 800, height: 2050 });
    expect(planKitchen(door.w, door.o()).corner).toMatchObject({ side: "left", wall: "west" });
    // Si el lado que gana no sirve, el otro: una puerta en la esquina del oeste deja la L hacia el este, aunque el oeste sea más largo.
    const blocked = kitchen({ width: 3000, depth: 2600 });
    addOpening(blocked.w, blocked.room.id, { wall: "east", type: "door", offset: 1500, width: 800, height: 2050 });
    addOpening(blocked.w, blocked.room.id, { wall: "west", type: "door", offset: 2000, width: 600, height: 2050 });
    expect(planKitchen(blocked.w, blocked.o()).corner).toMatchObject({ side: "right", wall: "east" });
  });

  it("con nevera: va a la punta libre del muro principal; si ahí no cabe, a la punta libre del de giro. Nunca en la esquina", () => {
    const { w, o } = kitchen();
    addFixture(w, o().roomId, "lavaplatos", "north", 1200);
    const { plan } = buildKitchen(w, o({ corner: { side: "right" }, appliances: [{ type: "fridge" }] }));
    expect(row(w, "north")[0]).toEqual(["Nevera", 25, 700]);
    expect(row(w, "north").at(-1)).toEqual(["Bajo esquinero", 2000, 1000]);
    expect(plan.skipped).toEqual([]);
    expect(uppers(w, "north")[0]).toEqual(["Puente nevera", 0, 750]);
    // Un muro principal corto: sin la nevera, solo cabe el esquinero y un bajo. Va al final del este, contra el muro sur.
    const short = kitchen({ width: 1600 });
    const s = buildKitchen(short.w, short.o({ corner: { side: "right" }, appliances: [{ type: "fridge" }] }));
    expect(s.plan.skipped).toEqual([]);
    expect(s.plan.turn!.appliances).toMatchObject([{ type: "fridge", offset: 2600 - 25 - 700 }]);
    expect(row(short.w, "east").at(-1)).toEqual(["Nevera", 1875, 700]);
    expect(row(short.w, "north")).toEqual([["Bajo 1", 0, 600], ["Bajo esquinero", 600, 1000]]);
    // Si no cabe en ningún brazo, el motivo de hoy, una vez: el del muro principal.
    const tiny = kitchen({ width: 1600, depth: 1500 });
    const t = buildKitchen(tiny.w, tiny.o({ corner: { side: "right" }, appliances: [{ type: "fridge" }] }));
    expect(t.plan.turn!.skipped).toEqual([]);
    expect(t.plan.skipped).toEqual([{ type: "fridge", reason: "Nevera: sin colocar. Pide 750 mm y fuera del esquinero quedan 600: no quedaría ni un mueble de 300." }]);
    const said = describeKitchen(t.plan).join(" ");
    expect(said.match(/Nevera: sin colocar/g)).toHaveLength(1);
    expect(said).toContain("Muro norte: Nevera: sin colocar. Pide 750 mm");
  });

  it("con torre: junto a la nevera, en la punta libre; si en ese brazo no cabe, en el otro", () => {
    const { w, o } = kitchen({ width: 4000, depth: 3000 });
    addFixture(w, o().roomId, "lavaplatos", "north", 1800);
    const { plan } = buildKitchen(w, o({ corner: { side: "right" }, appliances: [{ type: "fridge" }, { type: "oven", tower: true }] }));
    expect(plan.skipped).toEqual([]);
    expect(row(w, "north").slice(0, 2)).toEqual([["Nevera", 25, 700], ["Torre · bajo", 750, 600]]);
    expect(row(w, "north").at(-1)).toEqual(["Bajo esquinero", 3000, 1000]);
    // Sin sitio junto a la nevera, la torre va a la punta libre del muro de giro.
    const tight = kitchen();
    addFixture(tight.w, tight.o().roomId, "lavaplatos", "north", 1200);
    const t = buildKitchen(tight.w, tight.o({ corner: { side: "right" }, appliances: [{ type: "fridge" }, { type: "oven", tower: true }] }));
    expect([t.plan.skipped, t.plan.turn!.skipped]).toEqual([[], []]);
    expect(row(tight.w, "east").at(-1)).toEqual(["Torre · bajo", 2000, 600]);
    expect(row(tight.w, "north")[0]).toEqual(["Nevera", 25, 700]);
    expect(checkWorld(tight.w).filter((i) => NEVER.test(i.code))).toEqual([]);
  });

  it("con lavavajillas: junto al lavaplatos, en el brazo que lo tenga", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("east"), "punto de lavaplatos a 1,5 m de la izquierda");
    const { plan } = buildKitchen(w, o({ corner: { side: "right" }, appliances: [{ type: "dishwasher" }] }));
    // El norte no tiene desagüe: el lavavajillas va al este, junto al lavaplatos. La nota de que falta el lavaplatos no sale.
    expect(plan.appliances).toEqual([]);
    expect(row(w, "east")).toEqual([["Bajo 4", 650, 450], ["Bajo lavaplatos", 1100, 800], ["Lavavajillas", 1900, 600], ["Costado de remate", 2500, 18]]);
    const dw = named(w, "Lavavajillas"), sink = named(w, "Bajo lavaplatos");
    expect(dw.wall).toBe("east");
    expect(dw.offset + dw.params.width === sink.offset || sink.offset + sink.params.width === dw.offset).toBe(true);
    expect(describeKitchen(plan).join(" ")).not.toMatch(/No hay punto de lavaplatos/);
    expect([...plan.skipped, ...plan.turn!.skipped]).toEqual([]);
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
  });

  it("horno sin torre y estufa de piso: van al brazo que tiene el gas", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("east"), "punto de gas a 1,2 m de la izquierda");
    const oven = buildKitchen(w, o({ corner: { side: "right" }, appliances: [{ type: "oven" }] })).plan;
    expect(oven.modules.some((m) => m.role === "oven")).toBe(false);
    expect(oven.turn!.modules.filter((m) => m.role === "stove" || m.role === "oven").map((m) => [m.name, m.offset])).toEqual([["Bajo estufa", 650], ["Bajo horno", 1250]]);
    expect(describeKitchen(oven).join(" ")).not.toMatch(/eléctrica o de inducción/);
    // Aunque en el muro principal quepa como zona de cocción, el horno va con la estufa del gas: no salen dos zonas de cocción.
    const wide = kitchen({ width: 4000, depth: 3000 });
    runCommand(wide.w, wide.wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(wide.w, wide.wall("east"), "punto de gas a 1,2 m de la izquierda");
    const two = buildKitchen(wide.w, wide.o({ corner: { side: "right" }, appliances: [{ type: "oven" }] })).plan;
    expect(two.modules.filter((m) => m.role === "oven")).toEqual([]);
    expect(two.turn!.modules.filter((m) => m.role === "stove" || m.role === "oven").map((m) => m.name)).toEqual(["Bajo estufa", "Bajo horno"]);
    const ranged = kitchen();
    runCommand(ranged.w, ranged.wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(ranged.w, ranged.wall("east"), "punto de gas a 1,2 m de la izquierda");
    const r = buildKitchen(ranged.w, ranged.o({ corner: { side: "right" }, appliances: [{ type: "range" }, { type: "oven" }] })).plan;
    expect(r.turn!.appliances).toMatchObject([{ type: "range", offset: 650 }]);
    expect([...r.skipped, ...r.turn!.skipped]).toEqual([{ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }]);
  });

  it("con tomas: cada brazo pone las suyas sobre su mesón y detrás de sus aparatos", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("east"), "punto de gas a 1,2 m de la izquierda");
    const before = checkWorld(w).map((i) => i.message);
    const { plan, points } = buildKitchen(w, o({ corner: { side: "right" }, appliances: [{ type: "fridge" }, { type: "dishwasher" }], outlets: true }));
    expect(points.length).toBe(plan.points.length + plan.turn!.points.length);
    expect(plan.points.every((p) => p.offset > 0 && p.offset < 3000)).toBe(true);
    expect(points.filter((p) => p.wall === "east").length).toBe(plan.turn!.points.length);
    expect(plan.turn!.points.length).toBeGreaterThan(0);
    expect(checkWorld(w).filter((i) => !before.includes(i.message) && /point-covered|missing-connection/.test(i.code))).toEqual([]);
    const said = describeKitchen(plan);
    expect(said.filter((l) => /^Tomas nuevas en el muro (norte|este), con protección GFCI:/.test(l))).toHaveLength(2);
  });

  it("sin altos: ningún alto, ni el esquinero de arriba", () => {
    const { w, o } = kitchen();
    const { plan } = buildKitchen(w, o({ uppers: false }));
    expect(w.items.filter((i) => i.elevation > 0)).toEqual([]);
    expect(describeKitchen(plan).join(" ")).not.toMatch(/altos:|Alto esquinero/);
  });

  it("largos pedidos, contando la esquina en los dos brazos; si no caben, lo que da el tramo", () => {
    const { w, o } = kitchen({ width: 4000, depth: 3000 });
    const { plan } = buildKitchen(w, o({ length: 3000, corner: { side: "right", length: 2000 } }));
    expect(plan).toMatchObject({ from: 1000, length: 3000, turn: { from: 650, length: 1350 } });
    expect(describeKitchen(plan)[0]).toBe("Cocina en L de 3000 y 2000 mm, con la esquina entre el muro norte y el muro este.");
    const long = kitchen();
    const l = planKitchen(long.w, long.o({ length: 5000, corner: { side: "right", length: 3000 } }));
    expect(l).toMatchObject({ from: 0, length: 3000, turn: { length: 1950 } });
    expect(l.corner!.notes.slice(0, 2)).toEqual([
      "Pediste 5000 mm en el muro norte y el tramo libre desde la esquina da 3000: ese brazo quedó de 3000 mm.",
      "Pediste 3000 mm en el muro este y el tramo libre desde la esquina da 2600: ese brazo quedó de 2600 mm.",
    ]);
    // Por defecto, hasta 4 m por brazo.
    const big = kitchen({ width: 6000, depth: 5000 });
    expect(planKitchen(big.w, big.o({ corner: { side: "right" } }))).toMatchObject({ from: 2000, length: 4000, turn: { from: 650, length: 3350 } });
    // Menos que el esquinero, o que 650 y un módulo, no se puede.
    expect(() => planKitchen(w, o({ length: 900 }))).toThrow("La cocina en L pide al menos 1000 mm en el muro norte: lo que mide el esquinero. Pediste 900.");
    expect(() => planKitchen(long.w, long.o({ corner: { length: 900 } }))).toThrow("La cocina en L pide al menos 950 mm en el muro este: 650 desde la esquina y un módulo de 300. Pediste 900.");
  });

  it("algo en la esquina no deja armar la L: dice qué estorba, en qué muro, y que se puede pedir en línea", () => {
    const door = kitchen();
    addOpening(door.w, door.room.id, { wall: "east", type: "door", offset: 100, width: 800, height: 2050 });
    expect(() => planKitchen(door.w, door.o({ corner: { side: "right" } }))).toThrow('No se puede armar la cocina en L: en la esquina del muro norte con el muro este estorba una puerta, en el muro este. Puedes pedir la cocina en línea: escribe "cocina".');
    const col = kitchen();
    addBlock(col.w, col.room.id, { name: "Columna", x: 2700, z: 0, width: 300, depth: 300 });
    expect(() => planKitchen(col.w, col.o({ corner: { side: "right" } }))).toThrow("estorba Columna, en el muro norte.");
    const item = kitchen();
    placeCabinet(item.w, { roomId: item.room.id, wall: "north", offset: 2400, name: "Repisero", params: { width: 600, height: 900, depth: 400 } });
    expect(() => planKitchen(item.w, item.o({ corner: { side: "right" } }))).toThrow("estorba Repisero, en el muro norte.");
    const gas = kitchen();
    addFixture(gas.w, gas.room.id, "estufa", "north", 2600);
    expect(() => planKitchen(gas.w, gas.o({ corner: { side: "right" } }))).toThrow("estorba Gas · estufa, en el muro norte.");
    // Una ventana alta en la esquina no estorba a los bajos: la L se arma y el alto esquinero no se pone.
    const win = kitchen();
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 2400, width: 500, height: 800, sill: 1300 });
    const { plan } = buildKitchen(win.w, win.o({ corner: { side: "right" } }));
    expect(plan.modules.some((m) => m.name === "Alto esquinero")).toBe(false);
    expect(plan.notes).toContain("Alto esquinero: sin poner. En la esquina, a la altura de los altos, estorba una ventana u otro mueble.");
    expect(checkWorld(win.w).filter((i) => NEVER.test(i.code))).toEqual([]);
    // Nada a medias: no queda nada en el mundo tras el error.
    expect(door.w.items).toEqual([]);
  });

  it("ventana alta sobre el brazo de giro: los altos del este la dejan libre y los bajos siguen debajo", () => {
    const { w, room, o } = kitchen();
    addOpening(w, room.id, { wall: "east", type: "window", offset: 1200, width: 1000, height: 1000, sill: 1100 });
    const { plan } = buildKitchen(w, o({ corner: { side: "right" } }));
    expect(row(w, "east")).toEqual([["Bajo 4", 650, 600], ["Bajo 5", 1250, 675], ["Bajo 6", 1925, 675]]);
    expect(uppers(w, "east")).toEqual([["Alto 4", 400, 400], ["Alto 5", 800, 400], ["Alto 6", 2200, 400]]);
    // El primero, junto al alto esquinero, abre hacia el otro lado; ninguno tapa la ventana.
    expect(named(w, "Alto 4").params).toMatchObject({ doors: 1 });
    expect(named(w, "Alto 4").params.hingeSide).toBe("right");
    expect(armOf(plan, "east").notes).toContain("Junto al esquinero, el primer mueble lleva una sola puerta que abre hacia el otro lado: así no choca con él.");
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
  });

  it("junto a la esquina del brazo de giro no queda un hueco menor que un mueble: el lavaplatos se corre y deja uno de 300; y los altos no tapan una toma por arrancar a 400", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("east"), "punto de lavaplatos a 1,15 m de la izquierda");
    runCommand(w, wall("east"), "toma a 50 cm de la izquierda a 1,8 m del piso");
    const { plan } = buildKitchen(w, o({ corner: { side: "right" } }));
    // Centrado en su desagüe de 1150 quedaría a 750, a 100 del primer sitio: se corre a 950, con el desagüe a 200 de su costado, y deja un mueble de 300 de una puerta junto al esquinero.
    expect(row(w, "east")).toEqual([["Bajo 4", 650, 300], ["Bajo lavaplatos", 950, 800], ["Bajo 5", 1750, 425], ["Bajo 6", 2175, 425]]);
    expect(named(w, "Bajo 4").params).toMatchObject({ doors: 1, hingeSide: "right" });
    // La toma de 500 a 1,8 m quedaría detrás de un alto que arrancara a 400: los altos del este arrancan a 650, como los bajos.
    expect(uppers(w, "east")[0]).toEqual(["Alto 4", 650, 650]);
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
    expect(plan.corner!.notes).toContain("Entre el esquinero y el primer mueble del muro este quedan 50 mm: se tapan con una regleta del mismo tablero.");
  });

  it("brazo de giro muy corto: si después de los 650 no cabe un módulo de 300, error claro", () => {
    const { w, o } = kitchen({ depth: 900 });
    expect(() => planKitchen(w, o({ corner: { side: "right" } }))).toThrow('No se puede armar la cocina en L hacia la derecha: el muro este no da ni para un módulo de 300 mm después de los 650 de la esquina. Desde ella hay 900 mm libres. Puedes pedir la cocina en línea: escribe "cocina".');
    const door = kitchen();
    addOpening(door.w, door.room.id, { wall: "east", type: "door", offset: 800, width: 800, height: 2050 });
    expect(() => planKitchen(door.w, door.o({ corner: { side: "right" } }))).toThrow("Desde ella hay 800 mm libres.");
    // Con 950 justos, sale un módulo de 300.
    const exact = kitchen({ depth: 950 });
    buildKitchen(exact.w, exact.o({ corner: { side: "right" } }));
    expect(row(exact.w, "east")).toEqual([["Bajo 4", 650, 300]]);
  });

  it("cuarto que ya tiene muebles: la L los respeta, como la cocina en línea", () => {
    const { w, room, o } = kitchen({ width: 4000, depth: 3000 });
    placeCabinet(w, { roomId: room.id, wall: "north", offset: 0, name: "Alacena", params: { width: 800, height: 2000, depth: 400 } });
    placeCabinet(w, { roomId: room.id, wall: "east", offset: 2400, name: "Despensa", params: { width: 600, height: 2000, depth: 500 } });
    const { plan } = buildKitchen(w, o({ corner: { side: "right" } }));
    expect(plan).toMatchObject({ from: 800, length: 3200, turn: { from: 650, length: 1750 } });
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
  });

  it("nada a medias: el plan no toca el mundo, y si algo falla al colocar no queda ningún brazo", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("east"), "punto de lavaplatos a 1,5 m de la izquierda");
    const all = o({ corner: { side: "right" }, appliances: [{ type: "dishwasher" }], outlets: true });
    const before = JSON.stringify(w);
    expect(planKitchen(w, all).turn!.appliances.length).toBe(1);
    expect(JSON.stringify(w)).toBe(before);
    // El lavavajillas del este no se puede colocar: ni el norte, ni los muebles del este, ni las tomas quedan.
    const real = APPLIANCES.dishwasher.depth;
    APPLIANCES.dishwasher.depth = 100;
    try { expect(() => buildKitchen(w, all)).toThrow(/al menos 200 mm/); } finally { APPLIANCES.dishwasher.depth = real; }
    expect(JSON.stringify(w)).toBe(before);
    // Cuando sale, devuelve los muebles de los dos brazos: primero los del muro seleccionado.
    const { items, points } = buildKitchen(w, all);
    expect(items[0].wall).toBe("north");
    expect(items.at(-1)!.wall).toBe("east");
    expect(items.length).toBe(w.items.length);
    expect(points.length).toBeGreaterThan(0);
  });

  it("despiece, precio, armado y dibujo del esquinero: como cualquier mueble", async () => {
    const { w, o } = kitchen();
    buildKitchen(w, o({ corner: { side: "right" } }));
    const esq = named(w, "Bajo esquinero"), model = itemModel(esq);
    // Una puerta de 346 en los 350 del lado del cuarto, a 2 mm del costado izquierdo, que abre con bisagras a la izquierda.
    const door = model.panels.find((p) => p.id === "door")!;
    expect([door.qty, door.width, door.placement!.x, door.motion]).toEqual([1, 346, 2, expect.objectContaining({ axis: "left" })]);
    // La repisa de 962 lleva su refuerzo de canto: no se pandea.
    expect(model.panels.filter((p) => /shelf/.test(p.id)).map((p) => [p.id, p.name, p.height, p.width, p.qty])).toEqual([["shelf", "Repisa", 962, 577, 1], ["shelf-rail", "Refuerzo de repisa", 962, 60, 1]]);
    expect(validateFurniture(model)).toEqual([]);
    expect(validateFurniture(generateCabinet({ width: 1000, height: 900, depth: 600, shelves: 1, doors: 2, joinery: "minifix" })).map((i) => i.code)).toEqual(["shelf-sag"]);
    const rows = buildCutlist(model).rows;
    expect(rows.find((r) => r.name === "Refuerzo de repisa")).toMatchObject({ qty: 1, height: 962, width: 60, thickness: 18 });
    expect(model.hardware.find((h) => h.id === "hinge-35")).toMatchObject({ qty: 2 });
    // Entra al precio, al manual en sus tres niveles y al 3D.
    const quote = await quoteWorld(w, [new StaticCatalogProvider(catalog)], [esq.id]);
    expect(quote.subtotal).toBeGreaterThan(0);
    for (const level of ["guided", "normal", "expert"] as const) {
      const plan = buildAssemblyPlan(model, level);
      const used = plan.steps.flatMap((s) => s.partIds);
      for (const p of plan.parts) expect(used, `${level} ${p.id}`).toContain(p.id);
      expect(plan.steps.flatMap((s) => s.hardware).reduce((n, h) => n + h.qty, 0)).toBe(model.hardware.reduce((n, h) => n + h.qty, 0));
    }
    expect(buildAssemblyPlan(model, "guided").steps.some((s) => s.actions.some((a) => /refuerzo/.test(a)))).toBe(true);
    expect(assemblyHtml(model, esq.name)).toContain("Refuerzo de repisa");
    const gltf = JSON.parse(exportGltf(w)) as { nodes: { name?: string }[] };
    expect(gltf.nodes.some((n) => /Bajo esquinero/.test(n.name ?? ""))).toBe(true);
    expect(mergedModel(w).panels.some((p) => p.name === "Bajo esquinero · Refuerzo de repisa")).toBe(true);
    expect(describeWorld(w)).toContain("- Bajo esquinero (id: bajo-esquinero): 1000 x 900 x 600, en muro norte de 2000 a 3000; 1 puerta(s) (esquinero ciego: 650 mm sin puerta del lado derecho), 1 repisa(s)");
    // El alto esquinero, de 700: su repisa no necesita refuerzo.
    const up = itemModel(named(w, "Alto esquinero"));
    expect(up.panels.find((p) => p.id === "door")).toMatchObject({ width: 296 });
    expect(up.panels.some((p) => p.id === "shelf-rail")).toBe(false);
    expect(validateFurniture(up)).toEqual([]);
    // El mesón del brazo de giro arranca 12 mm antes de su módulo.
    const top = itemModel(named(w, "Bajo 4")).panels.find((p) => p.id === "countertop")!;
    expect([top.height, top.placement!.x]).toEqual([1962, -12]);
    // Un esquinero ciego lleva una sola puerta.
    expect(() => generateCabinet({ width: 1000, height: 900, depth: 600, doors: 2, blind: { side: "right", width: 650 } })).toThrow("Un esquinero ciego lleva una sola puerta");
  });

  it("sin `corner`, la cocina de siempre: ni esquinero ni brazo de giro", () => {
    const { w, room } = kitchen({ width: 4000, depth: 3000 });
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const { plan } = buildKitchen(w, { roomId: room.id, wall: "north" });
    expect(row(w, "north")).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo 3", 3200, 800]]);
    expect(describeKitchen(plan)[0]).toBe("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo(s) con mesón corrido y 5 alto(s).");
    expect(spanOnWall(room, "north", itemBox(room, w.items[0]))).toEqual([0, 800]);
  });
});

describe("cocina en L: casos de borde", () => {
  it("si la esquina le quita el sitio al módulo del lavaplatos o de la estufa, la L no se arma: dice qué punto y en qué muro", () => {
    // Una puerta a 70 cm deja en el norte 1500 mm hasta la esquina: la cocina en línea pone la estufa sobre el gas de 1800; con el esquinero, del gas a él quedan 200.
    const gas = kitchen();
    runCommand(gas.w, gas.wall("north"), "pon una puerta de 80 x 205 a 70 cm de la izquierda");
    runCommand(gas.w, gas.wall("north"), "punto de gas a 1,8 m de la izquierda");
    const r = runCommand(gas.w, gas.wall("north"), "cocina en L hacia la derecha");
    expect(r).toMatchObject({ ok: false, message: 'No se puede armar la cocina en L hacia la derecha: la esquina no deja sitio al módulo de la estufa sobre el punto de gas de 1800 mm, en el muro norte. Puedes pedir la cocina en línea: escribe "cocina".' });
    expect(gas.w.items).toEqual([]);
    expect(runCommand(gas.w, gas.wall("north"), "cocina").ok).toBe(true);
    expect(row(gas.w, "north")[0]).toEqual(["Bajo estufa", 1500, 600]);
    // Lo mismo con el lavaplatos: el desagüe de 1600 queda en 700 mm libres entre la puerta y el esquinero.
    const sink = kitchen();
    runCommand(sink.w, sink.wall("north"), "pon una puerta de 80 x 205 a 50 cm de la izquierda");
    runCommand(sink.w, sink.wall("north"), "punto de lavaplatos a 1,6 m de la izquierda");
    expect(() => planKitchen(sink.w, sink.o({ corner: { side: "right" }, appliances: [{ type: "dishwasher" }] }))).toThrow("la esquina no deja sitio al módulo del lavaplatos sobre el desagüe de 1600 mm, en el muro norte.");
    // En el muro de giro, igual: el gas de 700 del este queda entre los 650 de la esquina y una puerta a 1,1 m.
    const turn = kitchen();
    runCommand(turn.w, turn.wall("east"), "pon una puerta de 80 x 205 a 1,1 m de la izquierda");
    runCommand(turn.w, turn.wall("east"), "punto de gas a 70 cm de la izquierda");
    expect(() => planKitchen(turn.w, turn.o({ corner: { side: "right" } }))).toThrow("la esquina no deja sitio al módulo de la estufa sobre el punto de gas de 700 mm, en el muro este.");
    // Sin decir el lado, si la otra esquina sirve, la L va allá.
    expect(planKitchen(turn.w, turn.o()).corner).toMatchObject({ side: "left", wall: "west" });
  });

  it("un punto de gas en la esquina estorba a cualquier altura: arriba lo taparía el alto esquinero", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "punto de gas a 2,5 m de la izquierda a 1,7 m del piso");
    expect(runCommand(w, wall("north"), "cocina en L hacia la derecha")).toMatchObject({ ok: false, message: 'No se puede armar la cocina en L: en la esquina del muro norte con el muro este estorba Punto de gas, en el muro norte. Puedes pedir la cocina en línea: escribe "cocina".' });
    expect(w.items).toEqual([]);
    // En el muro de giro, el que queda detrás del alto esquinero del otro muro.
    const up = kitchen();
    runCommand(up.w, up.wall("east"), "punto de gas a 30 cm de la izquierda a 1,7 m del piso");
    expect(() => planKitchen(up.w, up.o({ corner: { side: "right" } }))).toThrow("estorba Punto de gas, en el muro este.");
  });

  it("el lavaplatos del giro no se corre si el mueble de 300 junto a la esquina taparía una toma: queda la regleta, dicha una vez", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("east"), "punto de lavaplatos a 1,1 m de la izquierda");
    runCommand(w, wall("east"), "toma a 66 cm de la izquierda a 30 cm del piso");
    const { plan } = buildKitchen(w, o({ corner: { side: "right" } }));
    // El lavaplatos se aparta 118 del esquinero, como junto a un aparato que sobresale, y no se corre a 950: el mueble de 650 a 950 taparía la toma de 660.
    expect(row(w, "east")[0]).toEqual(["Bajo lavaplatos", 768, 800]);
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
    expect(plan.corner!.notes).toContain("Entre el esquinero y el primer mueble del muro este quedan 168 mm: se tapan con una regleta del mismo tablero.");
    expect(describeKitchen(plan).join(" ")).not.toMatch(/Queda un remate/);
  });

  it("los altos del giro arrancan a 650 si el de 400 taparía un punto, con los mismos bordes del aviso", () => {
    // A la derecha: un interruptor a 610 del norte queda a 40 del costado de un alto que arranca en 650, fuera de él; el de 400 lo taparía.
    for (const [at, first] of [[610, 650], [360, 400], [611, 400]] as const) {
      const { w, o, wall } = kitchen();
      runCommand(w, wall("east"), `interruptor a ${at} mm de la izquierda a 1,6 m del piso`);
      buildKitchen(w, o({ corner: { side: "right" } }));
      expect(uppers(w, "east")[0][1], `interruptor a ${at}`).toBe(first);
      expect(checkWorld(w).filter((i) => NEVER.test(i.code) && /Alto 4/.test(i.message)), `interruptor a ${at}`).toEqual(at === 611 ? [expect.objectContaining({ code: "point-covered" })] : []);
    }
    // A la izquierda, en el oeste, la esquina es su punta derecha: un punto a 1990 (a 40 del final del brazo, en 1950).
    const { w, o, wall } = kitchen();
    runCommand(w, wall("west"), "interruptor a 1990 mm de la izquierda a 1,6 m del piso");
    buildKitchen(w, o({ corner: { side: "left" } }));
    const last = uppers(w, "west").at(-1)!;
    expect(Number(last[1]) + Number(last[2])).toBe(1950);
    expect(checkWorld(w).filter((i) => NEVER.test(i.code))).toEqual([]);
  });

  it("un esquinero ciego no lleva cajones", () => {
    const { w, o } = kitchen();
    buildKitchen(w, o({ corner: { side: "right" } }));
    const esq = named(w, "Bajo esquinero"), before = { ...esq.params };
    expect(runCommand(w, { kind: "item", itemId: esq.id }, "3 cajones")).toMatchObject({ ok: false, message: expect.stringContaining("Un esquinero ciego lleva una sola puerta, sin divisiones ni cajones") });
    expect(named(w, "Bajo esquinero").params).toEqual(before);
    expect(() => generateCabinet({ width: 1000, height: 900, depth: 600, doors: 1, drawers: 2, blind: { side: "right", width: 650 } })).toThrow("sin divisiones ni cajones");
  });

  it("lado por defecto: entre las esquinas que sirven, aunque la otra tenga más tramo", () => {
    // Un punto de gas a 30 cm en el este estorba a la esquina de la derecha: sin decir el lado, la L va a la izquierda; pedida a la derecha, el error.
    const { w, o, wall } = kitchen();
    runCommand(w, wall("east"), "punto de gas a 30 cm de la izquierda");
    expect(planKitchen(w, o()).corner).toMatchObject({ side: "left", wall: "west" });
    expect(() => planKitchen(w, o({ corner: { side: "right" } }))).toThrow("estorba Punto de gas, en el muro este.");
    // Un punto a 1039 mm de la esquina, a menos de 40 del borde del esquinero, también estorba; a 1040, no.
    const near = kitchen();
    addFixture(near.w, near.room.id, "lavaplatos", "north", 1961);
    expect(() => planKitchen(near.w, near.o({ corner: { side: "right" } }))).toThrow("estorba Desagüe · lavaplatos, en el muro norte.");
    const ok = kitchen();
    addFixture(ok.w, ok.room.id, "lavaplatos", "north", 1960);
    expect(planKitchen(ok.w, ok.o({ corner: { side: "right" } })).modules.find((m) => m.role === "sink")).toMatchObject({ offset: 1200 });
  });

  it("el arranque va con la esquina a la derecha y sin largo", () => {
    const { w, o } = kitchen();
    expect(() => planKitchen(w, o({ from: 1000, corner: { side: "left" } }))).toThrow('Con la esquina a la izquierda, la cocina arranca en ella: di su largo, por ejemplo "cocina en L de 3 m y 2 m".');
    expect(() => planKitchen(w, o({ from: 500, length: 2000 }))).toThrow("En la cocina en L el brazo de este muro llega hasta la esquina: di su largo o desde dónde arranca, no los dos.");
    expect(planKitchen(w, o({ from: 500 }))).toMatchObject({ from: 500, length: 2500, corner: { side: "right" } });
  });

  it("el lavavajillas del giro no cierra con costado contra la esquina: ahí va la regleta", () => {
    // El lavaplatos queda al final del este (de 1400 a 2200). A su izquierda, el lavavajillas dejaría 150 mm hasta los 650: no cabe un mueble, y un costado ahí quedaría junto al esquinero.
    const { w, o, wall } = kitchen();
    runCommand(w, wall("east"), "punto de lavaplatos a 2 m de la izquierda");
    const { plan } = buildKitchen(w, o({ corner: { side: "right", length: 2200 }, appliances: [{ type: "dishwasher" }] }));
    expect(row(w, "east")).toEqual([["Bajo 4", 650, 375], ["Bajo 5", 1025, 375], ["Bajo lavaplatos", 1400, 800]]);
    expect(w.items.some((i) => i.name === "Costado de remate" || i.name === "Lavavajillas")).toBe(false);
    expect([...plan.skipped, ...plan.turn!.skipped].map((s) => s.type)).toEqual(["dishwasher"]);
  });

  it("aparatos entre brazos: la estufa de piso se lleva el horno de torre a su brazo, y la nota eléctrica de la torre no sale si el otro brazo tiene la estufa", () => {
    const { w, o, wall } = kitchen();
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("east"), "punto de gas a 1,2 m de la izquierda");
    const r = buildKitchen(w, o({ corner: { side: "right" }, appliances: [{ type: "range" }, { type: "oven", tower: true }] })).plan;
    expect(r.turn!.appliances).toMatchObject([{ type: "range", offset: 650 }]);
    expect(w.items.some((i) => /Torre/.test(i.name))).toBe(false);
    expect([...r.skipped, ...r.turn!.skipped]).toEqual([{ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }]);
    // Torre en el norte, sin gas; la estufa del gas, en el este: no se dice que la estufa sea eléctrica.
    const t = kitchen({ width: 4000, depth: 3000 });
    runCommand(t.w, t.wall("north"), "punto de lavaplatos a 1,8 m de la izquierda");
    runCommand(t.w, t.wall("east"), "punto de gas a 1,5 m de la izquierda");
    const plan = buildKitchen(t.w, t.o({ corner: { side: "right" }, appliances: [{ type: "fridge" }, { type: "oven", tower: true }] })).plan;
    expect(plan.modules.some((m) => m.role === "tower")).toBe(true);
    expect(plan.turn!.modules.some((m) => m.role === "stove")).toBe(true);
    expect(describeKitchen(plan).join(" ")).not.toMatch(/eléctrica o de inducción/);
  });
});

describe("cocina en L: las frases", () => {
  /** La frase sobre el muro norte, y lo mismo pedido al motor en un cuarto gemelo: deben dejar el mismo mundo y decir lo mismo. */
  function same(text: string, opts: Partial<KitchenOptions>) {
    const a = kitchen({ width: 4000, depth: 3000 }), b = kitchen({ width: 4000, depth: 3000 });
    for (const k of [a, b]) { addFixture(k.w, k.room.id, "lavaplatos", "north", 1500); addFixture(k.w, k.room.id, "estufa", "east", 1600); }
    const r = runCommand(a.w, a.wall("north"), text);
    expect(r.ok, `${text}: ${r.message}`).toBe(true);
    const { plan } = buildKitchen(b.w, { roomId: b.room.id, wall: "north", ...opts });
    expect(a.w.items, text).toEqual(b.w.items);
    expect(a.w.rooms, text).toEqual(b.w.rooms);
    expect(r.message, text).toBe(describeKitchen(plan).join(" "));
    return { r, w: a.w };
  }

  it("\"en L\", \"en ele\", \"en forma de L\" y \"esquinera\": la L con el lado de siempre", () => {
    for (const text of ["cocina en L", "cocina en ele", "cocina en forma de L", "cocina esquinera", "Cocina en l", "pon una cocina en L", "COCINA EN L"]) {
      const { r } = same(text, { corner: {} });
      expect(r.message.startsWith("Cocina en L de 4000 y 3000 mm, con la esquina entre el muro norte y el muro este."), text).toBe(true);
    }
  });

  it("el lado: \"hacia la derecha\", \"a la izquierda\", \"girando a la derecha\"", () => {
    same("cocina en L hacia la derecha", { corner: { side: "right" } });
    same("cocina en L a la izquierda", { corner: { side: "left" } });
    same("cocina en L girando a la derecha", { corner: { side: "right" } });
    same("cocina en L hacia la izquierda", { corner: { side: "left" } });
    same("cocina en ele, a la izquierda", { corner: { side: "left" } });
  });

  it("los largos: \"de 3 m y 2 m\", \"de 3 x 2 m\", y con el lado antes o después", () => {
    same("cocina en L de 3 m y 2 m", { length: 3000, corner: { length: 2000 } });
    same("cocina en L de 3 x 2 m", { length: 3000, corner: { length: 2000 } });
    same("cocina en L de 3,2 y 2,4 m", { length: 3200, corner: { length: 2400 } });
    same("cocina en L de 300 x 180 cm hacia la izquierda", { length: 3000, corner: { side: "left", length: 1800 } });
    same("cocina en L a la izquierda de 3 m y 2 m", { length: 3000, corner: { side: "left", length: 2000 } });
    // Un solo largo es el del muro seleccionado.
    same("cocina en L de 3 m", { length: 3000, corner: {} });
    // El arranque: desde ahí hasta la esquina de la derecha.
    const { r } = same("cocina en L a 50 cm de la izquierda", { from: 500, corner: {} });
    expect(r.message.startsWith("Cocina en L de 3500 y 3000 mm, con la esquina entre el muro norte y el muro este. Muro norte, de 500 a 4000 mm:")).toBe(true);
  });

  it("con lo de siempre: aparatos, tomas, puente, torre, \"sin altos\"", () => {
    same("cocina en L con nevera, lavavajillas y tomas", { corner: {}, appliances: [{ type: "fridge" }, { type: "dishwasher" }], outlets: true });
    same("cocina en L sin altos", { corner: {}, uppers: false });
    same("cocina en L con nevera y horno de torre", { corner: {}, appliances: [{ type: "fridge" }, { type: "oven", tower: true }] });
    same("cocina en L con nevera, sin puente", { corner: {}, appliances: [{ type: "fridge" }], bridge: false });
    same("cocina en L de 3 m y 2 m con nevera de 80 cm y tomas", { length: 3000, corner: { length: 2000 }, appliances: [{ type: "fridge", width: 800 }], outlets: true });
    same("cocina en L hacia la derecha con horno", { corner: { side: "right" }, appliances: [{ type: "oven" }] });
    same("cocina en L con estufa de piso de 76 cm", { corner: {}, appliances: [{ type: "range", width: 760 }] });
  });

  it("\"cocina\", \"cocina con nevera\", \"cocina de 3 m\": en línea, como hoy", () => {
    same("cocina", {});
    same("cocina con nevera", { appliances: [{ type: "fridge" }] });
    same("cocina de 3 m", { length: 3000 });
    same("cocina lineal de 3 m sin altos", { length: 3000, uppers: false });
    same("cocina a 50 cm de la izquierda", { from: 500 });
  });

  it("el muro de giro dicho por su nombre: \"hacia el oeste\", \"girando al muro este\"; uno que no es vecino es un error", () => {
    same("cocina en L hacia el muro oeste", { corner: { side: "left" } });
    same("cocina en L hacia el oeste", { corner: { side: "left" } });
    same("cocina en L girando al muro oeste", { corner: { side: "left" } });
    same("cocina en L hacia el este", { corner: { side: "right" } });
    same("cocina en L de 3 m y 2 m hacia la pared oeste", { length: 3000, corner: { side: "left", length: 2000 } });
    // "este muro" es el seleccionado, no el muro este.
    same("cocina en L hacia este muro", { corner: {} });
    const { w, wall } = kitchen({ width: 4000, depth: 3000 });
    expect(runCommand(w, wall("north"), "cocina en L hacia el sur")).toMatchObject({ ok: false, message: "La cocina en L gira hacia un muro vecino del muro norte: el este, a la derecha, o el oeste, a la izquierda." });
    expect(w.items).toEqual([]);
    // Desde el oeste, el norte queda a la derecha.
    expect(runCommand(w, wall("west"), "cocina en L hacia el norte").ok).toBe(true);
    expect([...new Set(w.items.map((i) => i.wall))].sort()).toEqual(["north", "west"]);
  });

  it("los largos dichos de otras maneras, \"en L\" después de los largos o de los aparatos, y el fondo que no es largo", () => {
    same("cocina en L de 3 m y de 2 m", { length: 3000, corner: { length: 2000 } });
    same("cocina en L de 3 m de largo y 2 m", { length: 3000, corner: { length: 2000 } });
    same("cocina de 3 m en L", { length: 3000, corner: {} });
    same("cocina con nevera en L", { corner: {}, appliances: [{ type: "fridge" }] });
    same("cocina con nevera en L hacia la izquierda", { corner: { side: "left" }, appliances: [{ type: "fridge" }] });
    same("cocina en L de 60 cm de fondo", { corner: {} });
    same("cocina en L de 3 m y 2 m de alto", { length: 3000, corner: {} });
  });

  it("lo que impide la L se dice y no deja nada", () => {
    const { w, room, wall } = kitchen();
    addOpening(w, room.id, { wall: "east", type: "door", offset: 100, width: 800, height: 2050 });
    const r = runCommand(w, wall("north"), "cocina en L hacia la derecha");
    expect(r).toMatchObject({ ok: false, message: 'No se puede armar la cocina en L: en la esquina del muro norte con el muro este estorba una puerta, en el muro este. Puedes pedir la cocina en línea: escribe "cocina".' });
    expect(w.items).toEqual([]);
    // En línea sí sale.
    expect(runCommand(w, wall("north"), "cocina").ok).toBe(true);
  });

  it("con la habitación o un mueble seleccionados, lo de hoy", () => {
    const { w, room, wall } = kitchen();
    const whole: Selection = { kind: "room", roomId: room.id };
    const ROOM = 'La cocina se arma sobre un muro: haz clic en el muro y escribe "cocina" o "cocina con nevera y lavavajillas".';
    for (const text of ["cocina en L", "cocina en ele hacia la derecha", "cocina en L de 3 x 2 m", "cocina esquinera con nevera", "cocina en forma de L"]) {
      expect(runCommand(w, whole, text), text).toMatchObject({ ok: false, message: ROOM });
    }
    expect(room.blocks ?? []).toEqual([]);
    expect([room.width, room.depth]).toEqual([3000, 2600]);
    // Lo que hoy hace la habitación con "en L" sigue igual: es una esquina cerrada.
    expect(runCommand(w, whole, "recorta la esquina noreste 1 x 1 m en L").ok).toBe(true);
    expect(room.blocks).toHaveLength(1);
    placeCabinet(w, { roomId: room.id, wall: "south", offset: 1000, name: "Mueble", params: { width: 600, height: 900, depth: 600 } });
    const item: Selection = { kind: "item", itemId: w.items[0].id };
    expect(runCommand(w, item, "cocina en L")).toMatchObject({ ok: false, message: "Eso va en el muro, no en Mueble: haz clic en el muro sur y escríbelo otra vez." });
    expect(runCommand(w, item, "cocina en L a la izquierda")).toMatchObject({ ok: false });
    expect(w.items).toHaveLength(1);
    expect(w.items[0].offset).toBe(1000);
    expect(wall("north")).toBeDefined();
  });
});
