import { describe, expect, it } from "vitest";
import {
  addFixture, addOpening, addPoint, addRoom, APPLIANCES, buildCutPlan, buildKitchen, checkWorld, createWorld, describeKitchen, generateCabinet, itemBox, itemModel, mergedModel, missingConnections, NEED_NAME, overlaps, panelBox, placeCabinet, planKitchen, runCommand,
  type KitchenApplianceOption, type KitchenOptions, type Selection, type World,
} from "../src/index.js";

function setup(width = 4000) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width, depth: 3000, height: 2400 });
  return { w, room, north: { kind: "wall", roomId: room.id, wall: "north" } as Selection };
}
const widths = (w: World, elevation: number) => w.items.filter((i) => i.elevation === elevation).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);

describe("cocina por módulos", () => {
  it("acomoda el lavaplatos sobre su desagüe, la estufa sobre su gas y llena el resto", () => {
    const { w, room } = setup();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const { plan, items } = buildKitchen(w, { roomId: room.id, wall: "north" });
    expect(plan).toMatchObject({ from: 0, length: 4000 });
    expect(widths(w, 0)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo 3", 3200, 800]]);
    // La fila no deja huecos ni se solapa.
    const bases = w.items.filter((i) => i.elevation === 0).sort((a, b) => a.offset - b.offset);
    bases.forEach((b, i) => { if (i) expect(b.offset).toBe(bases[i - 1].offset + bases[i - 1].params.width); });
    // El del lavaplatos es de puertas y sin repisa; el de la estufa, abierto; los cajones, junto a la estufa.
    expect(bases.find((b) => b.name === "Bajo lavaplatos")!.params).toMatchObject({ doors: 2, shelves: 0 });
    expect(bases.find((b) => b.name === "Bajo estufa")!.params).toMatchObject({ doors: 0 });
    expect(bases.find((b) => b.name === "Cajonera de cocina")!.params).toMatchObject({ drawers: 3 });
    // Por construcción no hay cajones contra el sifón ni gas encerrado.
    expect(checkWorld(w).filter((i) => /service|gas|overlap|hits|shelf-sag/.test(i.code))).toEqual([]);
    // Las puertas de un módulo no chocan con el vecino por culpa del vuelo del mesón.
    expect(checkWorld(w).filter((i) => i.code === "motion-collision" && /choca con (Bajo|Cajonera|Alto)/.test(i.message))).toEqual([]);
    expect(items).toHaveLength(w.items.length);
    expect(plan.notes.join(" ")).toMatch(/Calado del lavaplatos: 760 x 440 mm/);
  });

  it("un solo mesón corrido cubre toda la fila y los demás módulos van debajo", () => {
    const { w, room } = setup();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    buildKitchen(w, { roomId: room.id, wall: "north", length: 2400, uppers: false });
    const bases = w.items.slice().sort((a, b) => a.offset - b.offset);
    expect(bases.map((b) => [!!b.params.countertop, !!b.params.underCountertop])).toEqual([[true, false], [false, true], [false, true]]);
    const top = itemModel(bases[0]).panels.find((p) => p.id === "countertop")!;
    expect([top.name, top.height, top.width]).toEqual(["Mesón corrido", 2400, 638]);
    // Todos los cuerpos bajan 18 mm para quedar a ras bajo el mesón.
    for (const b of bases) expect(itemModel(b).panels.find((p) => p.id === "side-left")!.height).toBe(882);
    // El mesón de 2,4 m cabe en un tablero; uno de 4 m no, y el plan lo dice.
    expect(buildCutPlan(mergedModel(w)).oversize).toEqual([]);
    const long = planKitchen(setup().w, { roomId: "cocina", wall: "north" });
    expect(long.notes.join(" ")).toMatch(/El mesón mide 4000 mm y no sale de un tablero de 2,44 m/);
    expect(buildCutPlan(generateCabinet(long.modules[0].params)).oversize.map((o) => o.name)).toEqual(["Mesón corrido"]);
    // El mesón queda justo encima de los cuerpos vecinos, sin meterse en ellos.
    const box = panelBox(top)!;
    expect(box.min[1]).toBe(882);
    const world = (b: typeof bases[number]) => itemBox(room, b);
    expect(overlaps(world(bases[0]), world(bases[1]), 1)).toBe(false);
  });

  it("los altos respetan la ventana y dejan libre sobre la estufa para la campana", () => {
    const { w, room } = setup();
    addOpening(w, room.id, { wall: "north", type: "window", offset: 600, width: 1200, height: 1000, sill: 1100 });
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const { plan } = buildKitchen(w, { roomId: room.id, wall: "north" });
    // Altos: de 0 a 600 (antes de la ventana), de 1800 a 2600 (hasta la estufa) y de 3200 a 4000.
    expect(widths(w, 1500)).toEqual([["Alto 1", 0, 600], ["Alto 2", 1800, 800], ["Alto 3", 3200, 800]]);
    expect(plan.notes.join(" ")).toMatch(/Sobre la estufa dejé libre para la campana/);
    expect(checkWorld(w).filter((i) => /blocks-window|overlap/.test(i.code))).toEqual([]);
    const none = setup();
    buildKitchen(none.w, { roomId: none.room.id, wall: "north", uppers: false });
    expect(none.w.items.every((i) => i.elevation === 0)).toBe(true);
  });

  it("usa el tramo libre, reparte en módulos de hasta 80 cm y avisa de lo que no cabe", () => {
    const { w, room } = setup(5000);
    addOpening(w, room.id, { wall: "north", type: "door", offset: 0, width: 900, height: 2050 });
    const plan = planKitchen(w, { roomId: room.id, wall: "north", uppers: false });
    // Arranca después de la puerta y se limita a 4 m.
    expect([plan.from, plan.length]).toEqual([900, 4000]);
    expect(plan.modules.map((m) => m.params.width)).toEqual([800, 800, 800, 800, 800]);
    expect(plan.notes.join(" ")).toMatch(/No hay punto de lavaplatos en este tramo/);
    // Un largo que no se reparte parejo: el último módulo se queda con el resto.
    expect(planKitchen(w, { roomId: room.id, wall: "north", length: 2000, uppers: false }).modules.map((m) => m.params.width)).toEqual([666, 666, 668]);
    expect(planKitchen(w, { roomId: room.id, wall: "north", length: 9000, uppers: false }).notes[0]).toMatch(/Pediste 9000 mm y el tramo libre da 4100/);
    // Lavaplatos y gas pegados: no pone módulo de estufa y lo explica.
    addFixture(w, room.id, "lavaplatos", "north", 2000);
    addFixture(w, room.id, "estufa", "north", 2300);
    const tight = planKitchen(w, { roomId: room.id, wall: "north", uppers: false });
    expect(tight.modules.some((m) => m.role === "stove")).toBe(false);
    expect(tight.notes.join(" ")).toMatch(/El punto de gas queda encima del módulo del lavaplatos/);
    // Sin tramo libre no hay cocina, y si un módulo falla no queda ninguno.
    const tiny = setup(1000);
    addOpening(tiny.w, tiny.room.id, { wall: "north", type: "door", offset: 100, width: 800, height: 2050 });
    expect(() => buildKitchen(tiny.w, { roomId: tiny.room.id, wall: "north" })).toThrow(/no hay un tramo libre/);
    expect(tiny.w.items).toHaveLength(0);
  });

  it("se pide con palabras sobre un muro", () => {
    const { w, room, north } = setup();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    const r = runCommand(w, north, "cocina de 2,4 m sin altos");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toMatch(/Cocina de 2400 mm en el muro norte, desde 0 mm de la izquierda: 3 bajo\(s\) con mesón corrido\. Bajos: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 800\./);
    expect(w.items).toHaveLength(3);
    expect(r.select).toEqual({ kind: "item", itemId: w.items[0].id });
    // Con estufa y lavaplatos en la frase sigue siendo una cocina, no puntos de servicio.
    const other = setup();
    const full = runCommand(other.w, other.north, "cocina con estufa y lavaplatos a 20 cm de la izquierda");
    expect(full.ok, full.message).toBe(true);
    expect(other.room.points).toBeUndefined();
    expect(other.w.items.filter((i) => i.elevation === 0)[0].offset).toBe(200);
    expect(other.w.items.some((i) => i.elevation === 1500)).toBe(true);
    // Una cajonera sigue siendo un mueble suelto, no una cocina.
    expect(runCommand(other.w, { kind: "wall", roomId: other.room.id, wall: "south" }, "cajonera de 80 x 90 x 50").message).toMatch(/^Cajonera de 800/);
  });
});

/** Cuarto "Cocina" con el muro norte libre, y las opciones de la orden sobre ese muro. */
function kitchen(width = 4000, height = 2400, depth = 3000) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width, depth, height });
  return { w, room, o: { roomId: room.id, wall: "north" } as KitchenOptions };
}
const T = (...types: KitchenApplianceOption["type"][]): KitchenApplianceOption[] => types.map((type) => ({ type }));
/** Un electrodoméstico que ya estaba en el muro norte, con sus medidas de costumbre. */
const put = (w: World, type: string, offset: number, depth = APPLIANCES[type].depth) => placeCabinet(w, { roomId: "cocina", wall: "north", offset, params: { width: APPLIANCES[type].width, height: APPLIANCES[type].height, depth }, appliance: { type } });
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
const issues = (w: World, code: RegExp) => checkWorld(w).filter((i) => code.test(i.code));
const text = (plan: Parameters<typeof describeKitchen>[0]) => describeKitchen(plan).join(" ");
const ONE_DOOR = "Junto a un aparato que sobresale, el mueble lleva una sola puerta que abre hacia el otro lado.";
const NO_DOORS = "Entre dos aparatos que sobresalen, el mueble va abierto, sin puertas.";

describe("cocina con electrodomésticos", () => {
  it("sin electrodomésticos no cambia nada", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    expect(planKitchen(w, o)).toEqual(planKitchen(w, { ...o, appliances: [] }));
    const { plan } = buildKitchen(w, o);
    expect([plan.appliances, plan.skipped]).toEqual([[], []]);
    expect(widths(w, 0)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo 3", 3200, 800]]);
    expect(widths(w, 1500)).toEqual([["Alto 1", 0, 650], ["Alto 2", 650, 650], ["Alto 3", 1300, 650], ["Alto 4", 1950, 650], ["Alto 5", 3200, 800]]);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }] });
    // El texto es el de hoy, letra por letra, salvo las notas de los calados, que ahora dan su medida y su sitio.
    expect(text(plan)).toMatch(/^Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo\(s\) con mesón corrido y 5 alto\(s\)\. Bajos: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 500 · Cajonera de cocina 500 · Bajo estufa 600 · Bajo 3 800\./);
    expect(text(plan)).toHaveLength(843);
  });

  it("nevera en la punta y lavavajillas junto al lavaplatos, bajo el mesón", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const { plan, items } = buildKitchen(w, { ...o, appliances: T("fridge", "dishwasher") });
    // La nevera lleva 25 mm de aire por lado; entre su hueco y el lavaplatos queda una regleta de 125.
    expect(widths(w, 0)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Bajo 1", 2275, 325], ["Bajo estufa", 2600, 600], ["Cajonera de cocina", 3200, 800]]);
    expect(named(w, "Nevera")).toMatchObject({ kind: "appliance", appliance: { type: "fridge" } });
    expect(named(w, "Lavavajillas")).toMatchObject({ kind: "appliance", appliance: { type: "dishwasher" } });
    expect(named(w, "Bajo lavaplatos").params).toMatchObject({ doors: 2, countertop: { span: 3125 } });
    expect(named(w, "Bajo 1").params.doors).toBe(1);
    expect(named(w, "Bajo estufa").params.doors).toBe(0);
    // Sin altos sobre la estufa, y sobre la nevera solo su puente; el alto que toca la nevera lleva una puerta que abre hacia el otro lado.
    expect(widths(w, 1500)).toEqual([["Alto 1", 750, 600], ["Alto 2", 1350, 625], ["Alto 3", 1975, 625], ["Alto 4", 3200, 800]]);
    expect(named(w, "Alto 1").params).toMatchObject({ doors: 1, hingeSide: "right" });
    expect(w.items.filter((i) => i.elevation > 0 && i.elevation !== 1500).map((i) => [i.name, i.offset, i.params.width, i.elevation])).toEqual([["Puente nevera", 0, 750, 1800]]);
    // Los muebles van primero: el primero sigue siendo el que se selecciona. Son los 10 de antes y el puente.
    expect(items).toHaveLength(11);
    expect(w.items).toHaveLength(11);
    expect(items[0].name).toBe("Bajo lavaplatos");
    const said = text(plan);
    expect(said.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    expect(said).toContain("Queda un remate de 125 mm a 750 mm de la izquierda");
    expect(said).toContain(ONE_DOOR);
    expect(said).toContain("Falta por conectar: Nevera (una toma eléctrica); Lavavajillas (una toma eléctrica).");
    // Avisos: solo los verdaderos. Al lavavajillas le falta la toma, no el agua.
    const missing = issues(w, /missing-connection/);
    expect(missing).toHaveLength(2);
    for (const i of missing) expect(i.message).toMatch(/no tiene una toma eléctrica a menos de un metro/);
    expect(issues(w, /drill-band/).map((i) => i.itemId)).toEqual(["alto-1", "alto-1"]);
    // El puente llega hasta la esquina: su puerta de ese lado da el mismo aviso que la del alto de la otra punta.
    expect(issues(w, /motion-collision/).map((i) => i.message)).toEqual([expect.stringMatching(/^Puente nevera: .* choca con muro oeste/), expect.stringMatching(/^Alto 4: .* choca con muro este/)]);
    expect(issues(w, /items-overlap|front-clearance|service-drawers|service-shelf|gas-enclosed|door-too-wide/)).toEqual([]);
    // Sin puente, lo demás es idéntico: los mismos muebles y aparatos, en el mismo orden.
    const plain = kitchen();
    addFixture(plain.w, plain.room.id, "lavaplatos", "north", 1200);
    addFixture(plain.w, plain.room.id, "estufa", "north", 2900);
    buildKitchen(plain.w, { ...plain.o, appliances: T("fridge", "dishwasher"), bridge: false });
    expect(plain.w.items).toEqual(w.items.filter((i) => i.name !== "Puente nevera"));
  });

  it("el horno va en su mueble junto a la estufa, y con las tomas puestas no queda aviso de conexión", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const { plan, items } = buildKitchen(w, { ...o, appliances: T("fridge", "dishwasher", "oven") });
    // A la derecha del "Bajo horno" queda una regleta de 3800 a 4000.
    expect(widths(w, 0)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Bajo 1", 2275, 325], ["Bajo estufa", 2600, 600], ["Bajo horno", 3200, 600]]);
    expect(named(w, "Bajo lavaplatos").params.countertop).toEqual({ span: 2925, cutouts: [{ kind: "sink", x: 50, y: 50, width: 730, depth: 440 }, { kind: "cooktop", x: 1745, y: 50, width: 560, depth: 490 }] });
    expect(plan.modules.find((m) => m.name === "Bajo horno")).toMatchObject({ role: "oven", params: { doors: 0, shelves: 0 } });
    expect(named(w, "Horno")).toMatchObject({ kind: "appliance", appliance: { type: "oven" }, offset: 3218, elevation: 118, params: { width: 564, height: 600, depth: 550 } });
    expect(widths(w, 1500)).toEqual([["Alto 1", 750, 600], ["Alto 2", 1350, 625], ["Alto 3", 1975, 625], ["Alto 4", 3200, 800]]);
    // Los 11 de antes y el puente de la nevera.
    expect(items).toHaveLength(12);
    expect([items.filter((i) => i.kind === "cabinet" && i.elevation === 0).length, items.filter((i) => i.elevation === 1500).length, items.filter((i) => i.name === "Puente nevera").length, items.filter((i) => i.kind === "appliance").length]).toEqual([4, 4, 1, 3]);
    const said = text(plan);
    expect(said).toContain("4 bajo(s) con mesón corrido, 3 electrodoméstico(s) y 5 alto(s)");
    expect(said).toContain(" · Bajo estufa 600 · Bajo horno 600 (con Horno).");
    expect(said).toContain("Queda un remate de 200 mm a 3800 mm de la izquierda");
    expect(said).toContain("Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.");
    // El horno dentro de su mueble está empotrado, no solapado; a los tres solo les falta la toma.
    const missing = issues(w, /missing-connection/);
    expect(missing).toHaveLength(3);
    for (const i of missing) expect(i.message).toMatch(/no tiene una toma eléctrica a menos de un metro/);
    expect(issues(w, /items-overlap|front-clearance|gas-enclosed/)).toEqual([]);
    // La nota "Falta por conectar" sale de la misma cuenta que el aviso: puntos a un metro o menos del volumen.
    const lacks = (name: string) => missingConnections(room, named(w, name).appliance!.type, itemBox(room, named(w, name)));
    expect([lacks("Nevera"), lacks("Lavavajillas"), lacks("Horno")]).toEqual([["outlet"], ["outlet"], ["outlet"]]);
    expect(missingConnections(room, "dishwasher", itemBox(room, named(w, "Horno")))).toEqual(["water", "drain", "outlet"]);
    expect(NEED_NAME.outlet).toBe("una toma eléctrica");
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 375, height: 1200 });
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 1975, height: 1100 });
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 3900, height: 1100 });
    expect(issues(w, /missing-connection|point-covered|outlet-near-water|gas-near-electric/)).toEqual([]);
    expect([lacks("Nevera"), lacks("Lavavajillas"), lacks("Horno")]).toEqual([[], [], []]);
    const left = checkWorld(w);
    // Los 5 de los altos y uno del puente, que se cuelga sobre la vertical de la toma de la nevera.
    expect(left.filter((i) => i.code === "drill-band")).toHaveLength(6);
    expect(left.filter((i) => i.code === "drill-band" && i.itemId === "puente-nevera").map((i) => i.message)).toEqual([expect.stringMatching(/^Puente nevera se fija al muro norte sobre la vertical de toma \(a 375 mm de la izquierda\)/)]);
    expect(left.filter((i) => i.code !== "drill-band").map((i) => i.message)).toEqual([expect.stringMatching(/^Puente nevera: .* choca con muro oeste/), expect.stringMatching(/^Alto 4: .* choca con muro este/)]);
    // Los aparatos no entran al despiece; el mueble del horno sí.
    const panels = mergedModel(w).panels.map((p) => p.name);
    expect(panels.filter((p) => /^(Nevera|Lavavajillas|Horno) · /.test(p))).toEqual([]);
    expect(panels.filter((p) => p.startsWith("Bajo horno · "))).toHaveLength(6);
  });

  it("sin puntos en el muro la nevera va igual y el lavavajillas dice qué le falta", () => {
    const { w, o } = kitchen();
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge", "dishwasher") });
    expect(widths(w, 0)).toEqual([["Nevera", 25, 700], ["Bajo 1", 750, 600], ["Bajo 2", 1350, 662], ["Bajo 3", 2012, 662], ["Bajo 4", 2674, 662], ["Bajo 5", 3336, 664]]);
    expect(widths(w, 1500)).toEqual([["Alto 1", 750, 600], ["Alto 2", 1350, 662], ["Alto 3", 2012, 662], ["Alto 4", 2674, 662], ["Alto 5", 3336, 664]]);
    // Solo el módulo que toca la nevera baja a 600 y a una puerta; los demás siguen de dos.
    expect(named(w, "Bajo 1").params).toMatchObject({ doors: 1, hingeSide: "right", countertop: { span: 3250 } });
    expect(named(w, "Alto 1").params).toMatchObject({ doors: 1, hingeSide: "right" });
    for (const n of ["Bajo 2", "Bajo 3", "Bajo 4", "Bajo 5", "Alto 2", "Alto 5"]) expect(named(w, n).params.doors).toBe(2);
    const reason = "Lavavajillas: sin colocar. Va junto al lavaplatos y aquí no hay punto de lavaplatos. Deshaz, ponlo y pide la cocina otra vez.";
    expect(plan.skipped).toEqual([{ type: "dishwasher", reason }]);
    expect(plan.notes.indexOf(reason)).toBeGreaterThanOrEqual(0);
    expect(plan.notes.indexOf(reason)).toBeLessThan(plan.notes.findIndex((n) => n.startsWith("No hay punto de lavaplatos en este tramo")));
    expect(issues(w, /missing-connection/).map((i) => i.itemId)).toEqual(["nevera"]);
    expect(issues(w, /motion-collision/).map((i) => i.message)).toEqual([expect.stringMatching(/^Bajo 5: .* choca con muro este/), expect.stringMatching(/^Puente nevera: .* choca con muro oeste/), expect.stringMatching(/^Alto 5: .* choca con muro este/)]);
  });

  it("la estufa de piso toma el sitio del módulo de la estufa y parte el mesón en dos tramos", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 900);
    addFixture(w, room.id, "estufa", "north", 2300);
    const { plan } = buildKitchen(w, { ...o, appliances: T("range", "fridge") });
    expect(widths(w, 0)).toEqual([["Bajo 1", 0, 500], ["Bajo lavaplatos", 500, 800], ["Cajonera de cocina", 1300, 700], ["Estufa de piso", 2000, 600], ["Bajo 2", 2600, 325], ["Bajo 3", 2925, 325], ["Nevera", 3275, 700]]);
    expect(named(w, "Estufa de piso")).toMatchObject({ kind: "appliance", appliance: { type: "range" } });
    expect(w.items.some((i) => i.name === "Bajo estufa")).toBe(false);
    // Un mesón por tramo: lo lleva el primer mueble de cada uno y los demás van debajo.
    const bases = w.items.filter((i) => i.kind === "cabinet" && i.elevation === 0);
    expect(bases.filter((b) => b.params.countertop).map((b) => [b.name, b.params.countertop!.span])).toEqual([["Bajo 1", 2000], ["Bajo 2", 650]]);
    expect(bases.filter((b) => !b.params.countertop).every((b) => b.params.underCountertop)).toBe(true);
    // Sobre la estufa de piso va la campana y sobre la nevera, su puente, del ancho del hueco.
    expect(widths(w, 1500)).toEqual([["Alto 1", 0, 666], ["Alto 2", 666, 666], ["Alto 3", 1332, 668], ["Alto 4", 2600, 325], ["Alto 5", 2925, 325]]);
    expect(widths(w, 1800)).toEqual([["Puente nevera", 3250, 750]]);
    expect(plan.notes).toEqual(expect.arrayContaining(["Nevera: a la izquierda, queda muy cerca del lavaplatos. Va a la derecha.", "El mesón va en 2 tramos: 2000 y 650 mm.", "Sobre la estufa dejé libre para la campana."]));
    expect(plan.notes.join(" ")).not.toMatch(/calado de la estufa/);
    expect(text(plan)).toContain("5 bajo(s) con mesón en 2 tramos, 2 electrodoméstico(s) y 6 alto(s)");
    expect(text(plan)).toContain("Altos: Alto 1 666 · Alto 2 666 · Alto 3 668 · Alto 4 325 · Alto 5 325 · Puente nevera 750.");
    // La estufa de piso tiene su gas detrás: solo a la nevera le falta la toma.
    expect(issues(w, /missing-connection/).map((i) => i.itemId)).toEqual(["nevera"]);
    expect(issues(w, /gas-enclosed|items-overlap/)).toEqual([]);

    // Si la estufa de piso dejara la cocina sin muebles, no se coloca y queda el "Bajo estufa".
    const short = kitchen(1800);
    addOpening(short.w, short.room.id, { wall: "north", type: "door", offset: 350, width: 800, height: 2050 });
    addPoint(short.w, short.room.id, { kind: "gas", wall: "north", offset: 1400 });
    const only = buildKitchen(short.w, { ...short.o, appliances: T("range") });
    expect([only.plan.from, only.plan.length]).toEqual([1150, 650]);
    expect(widths(short.w, 0)).toEqual([["Bajo estufa", 1150, 600]]);
    expect(only.plan.skipped).toEqual([{ type: "range", reason: "Estufa de piso: sin colocar. No quedaría ni un mueble en la cocina." }]);
  });

  it("lo que no cabe no detiene la orden: lo dice con los números y la cocina sale", () => {
    // Muro corto: no hay sitio para el lavavajillas con un mueble a cada lado. Va en la punta, con su costado de remate (ver kitchen-endpanel.test.ts).
    const { w, room, o } = kitchen(2400);
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge", "dishwasher") });
    expect(widths(w, 0)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Costado de remate", 2275, 18]]);
    expect(named(w, "Bajo lavaplatos").params.countertop).toEqual({ span: 1418, cutouts: [{ kind: "sink", x: 50, y: 50, width: 730, depth: 440 }] });
    expect(widths(w, 1500)).toEqual([["Alto 1", 750, 550], ["Alto 2", 1300, 550], ["Alto 3", 1850, 550]]);
    expect(named(w, "Alto 1").params).toMatchObject({ doors: 1, hingeSide: "right" });
    expect(plan.appliances.map((a) => a.type)).toEqual(["fridge", "dishwasher"]);
    expect(plan.notes.join(" ")).toContain("Queda un remate de 125 mm a 750 mm de la izquierda");
    expect(issues(w, /motion-collision/).filter((i) => /choca con Nevera/.test(i.message))).toEqual([]);
    // Un poco más corto, ni con costado: después del lavavajillas quedan 15 mm y el tablero mide 18. La cocina sale sin él y lo dice con los números.
    const shorter = kitchen(2290);
    addFixture(shorter.w, shorter.room.id, "lavaplatos", "north", 1200);
    const cut = buildKitchen(shorter.w, { ...shorter.o, appliances: T("fridge", "dishwasher") }).plan;
    expect(widths(shorter.w, 0)).toEqual([["Bajo 1", 0, 615], ["Bajo lavaplatos", 615, 800], ["Nevera", 1565, 700]]);
    expect(cut.appliances.map((a) => a.type)).toEqual(["fridge"]);
    expect(cut.skipped[0].reason).toBe("Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 615 mm a la izquierda del lavaplatos y 125 a la derecha.");

    // Cuarto bajo: la nevera no entra, pero no tumba la orden.
    const low = kitchen(3000, 1700);
    addFixture(low.w, low.room.id, "lavaplatos", "north", 1200);
    const built = buildKitchen(low.w, { ...low.o, appliances: T("fridge") });
    expect(widths(low.w, 0)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 700], ["Bajo 3", 2300, 700]]);
    expect(named(low.w, "Bajo 1").params.countertop).toEqual({ span: 3000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }] });
    expect(low.w.items.some((i) => i.elevation > 0 || i.kind === "appliance")).toBe(false);
    expect([built.plan.appliances, built.plan.skipped]).toEqual([[], [{ type: "fridge", reason: "Nevera: sin colocar. Mide 1750 mm de alto y el cuarto 1700." }]]);
    expect(text(built.plan)).toContain("El cuarto mide 1700 mm de alto: no caben muebles altos a 1500 mm.");

    // Cocina corta: ni se intenta, y lo dice con los números.
    const tiny = planKitchen(kitchen().w, { ...o, length: 1000, appliances: T("fridge") });
    expect(tiny.skipped).toEqual([{ type: "fridge", reason: "Nevera: sin colocar. Pide 750 mm y la cocina mide 1000: no quedaría ni un mueble de 300." }]);
  });

  it("rodea la nevera que ya estaba en medio del muro, con mesón a los dos lados", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 800);
    addFixture(w, room.id, "estufa", "north", 3300);
    put(w, "fridge", 1800);
    const { plan, items } = buildKitchen(w, o);
    expect(widths(w, 0)).toEqual([["Bajo 1", 0, 400], ["Bajo lavaplatos", 400, 800], ["Bajo 2", 1200, 600], ["Nevera", 1800, 700], ["Cajonera de cocina", 2500, 500], ["Bajo estufa", 3000, 600], ["Bajo 3", 3600, 400]]);
    expect(widths(w, 1500)).toEqual([["Alto 1", 0, 600], ["Alto 2", 600, 600], ["Alto 3", 1200, 600], ["Alto 4", 2500, 500], ["Alto 5", 3600, 400]]);
    expect([named(w, "Bajo 1").params.countertop, named(w, "Cajonera de cocina").params.countertop]).toEqual([{ span: 1800, cutouts: [{ kind: "sink", x: 420, y: 50, width: 760, depth: 440 }] }, { span: 1500, cutouts: [{ kind: "cooktop", x: 520, y: 50, width: 560, depth: 490 }] }]);
    // Los vecinos de la nevera llevan una puerta con la bisagra del lado contrario a ella.
    expect(named(w, "Bajo 2").params).toMatchObject({ doors: 1 });
    expect(named(w, "Bajo 2").params.hingeSide).toBeUndefined();
    expect(named(w, "Alto 3").params).toMatchObject({ doors: 1 });
    expect(named(w, "Alto 4").params).toMatchObject({ doors: 1, hingeSide: "right" });
    // No se coloca otra nevera: la que estaba vuelve en el plan con su id. Los 11 muebles de antes y el puente, a su ancho.
    expect(items).toHaveLength(12);
    expect(widths(w, 1800)).toEqual([["Puente nevera", 1800, 700]]);
    expect(items.every((i) => i.kind === "cabinet")).toBe(true);
    expect(w.items.filter((i) => i.name === "Nevera")).toHaveLength(1);
    expect(plan.appliances).toEqual([expect.objectContaining({ type: "fridge", offset: 1800, existingId: "nevera" })]);
    expect(text(plan)).toContain("6 bajo(s) con mesón en 2 tramos, 1 electrodoméstico(s) y 6 alto(s). De izquierda a derecha: Bajo 1 400 · Bajo lavaplatos 800 · Bajo 2 600 · Nevera 700 (ya estaba) · Cajonera de cocina 500 · Bajo estufa 600 · Bajo 3 400. Altos: Alto 1 600 · Alto 2 600 · Alto 3 600 · Puente nevera 700 · Alto 4 500 · Alto 5 400.");
    expect(plan.notes).toContain("El mesón va en 2 tramos: 1800 y 1500 mm.");
    expect(issues(w, /items-overlap/)).toEqual([]);
    expect(issues(w, /motion-collision/).filter((i) => /choca con Nevera/.test(i.message))).toEqual([]);
  });

  it("el lavavajillas que ya estaba queda bajo el mesón y no se repite", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    put(w, "dishwasher", 1600);
    const plan = planKitchen(w, o);
    expect(plan.modules.filter((m) => m.role !== "upper").map((m) => [m.name, m.offset, m.params.width])).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 2200, 600], ["Bajo 3", 2800, 600], ["Bajo 4", 3400, 600]]);
    expect(plan.modules.filter((m) => m.role === "upper").map((m) => [m.offset, m.params.width])).toEqual([[0, 800], [800, 800], [1600, 800], [2400, 800], [3200, 800]]);
    // Cabe bajo el mesón y tiene mueble a los dos lados: un solo mesón de 4 m.
    expect(plan.modules.filter((m) => m.params.countertop).map((m) => [m.name, m.params.countertop!.span])).toEqual([["Bajo 1", 4000]]);
    expect(text(plan)).toContain("De izquierda a derecha: Bajo 1 800 · Bajo lavaplatos 800 · Lavavajillas 600 (ya estaba) · Bajo 2 600 · Bajo 3 600 · Bajo 4 600.");
    // Pedir uno que ya está no lo repite ni cambia el resto.
    const again = buildKitchen(w, { ...o, appliances: T("dishwasher") });
    expect(again.plan.skipped).toEqual([{ type: "dishwasher", reason: "Lavavajillas: ya está en este muro. Queda en su sitio." }]);
    expect(again.plan.modules).toEqual(plan.modules);
    expect(w.items.filter((i) => i.kind === "appliance")).toHaveLength(1);
    expect(issues(w, /items-overlap/)).toEqual([]);
  });

  it("los puntos detrás de un aparato que ya estaba son de ese aparato", () => {
    // La lavadora en la punta, con su agua y su desagüe detrás: no le quita el módulo al lavaplatos.
    const { w, room, o } = kitchen();
    put(w, "washer", 0);
    addFixture(w, room.id, "lavadora", "north", 300);
    addFixture(w, room.id, "lavaplatos", "north", 2000);
    const { plan } = buildKitchen(w, o);
    expect([plan.from, plan.length, plan.appliances]).toEqual([600, 3400, []]);
    expect(widths(w, 0)).toEqual([["Lavadora", 0, 600], ["Bajo 1", 600, 500], ["Bajo 2", 1100, 500], ["Bajo lavaplatos", 1600, 800], ["Bajo 3", 2400, 800], ["Bajo 4", 3200, 800]]);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 3400, cutouts: [{ kind: "sink", x: 1020, y: 50, width: 760, depth: 440 }] });
    expect(widths(w, 1500).map(([, at, width]) => [at, width])).toEqual([[600, 680], [1280, 680], [1960, 680], [2640, 680], [3320, 680]]);
    expect(issues(w, /service-shelf|service-drawers|items-overlap/)).toEqual([]);
    expect(plan.notes.join(" ")).not.toMatch(/No hay punto de lavaplatos en este tramo/);
  });

  it("la nevera no tapa puertas ni ventanas", () => {
    // Puerta del muro vecino junto a la esquina: su vano queda de 620 a 1520 mm de la esquina noroeste.
    const door = kitchen();
    addOpening(door.w, door.room.id, { wall: "west", type: "door", offset: 1480, width: 900, height: 2050 });
    const a = buildKitchen(door.w, { ...door.o, appliances: T("fridge") });
    expect(widths(door.w, 0)).toEqual([["Bajo 1", 0, 662], ["Bajo 2", 662, 662], ["Bajo 3", 1324, 662], ["Bajo 4", 1986, 664], ["Bajo 5", 2650, 600], ["Nevera", 3275, 700]]);
    expect(named(door.w, "Bajo 1").params.countertop).toEqual({ span: 3250 });
    expect(named(door.w, "Bajo 5").params.doors).toBe(1);
    expect(a.plan.notes).toContain("Nevera: a la izquierda, taparía una puerta. Va a la derecha.");
    expect(issues(door.w, /blocks-door/)).toEqual([]);

    // La cocina arranca a 20 cm de la esquina: la nevera ya no tapa la puerta, pero quedaría frente a ella.
    const front = kitchen();
    addOpening(front.w, front.room.id, { wall: "west", type: "door", offset: 1480, width: 900, height: 2050 });
    const b = buildKitchen(front.w, { ...front.o, from: 200, appliances: [{ type: "fridge", side: "left" }] });
    expect(b.plan.notes).toContain("Nevera: a la izquierda, quedaría frente a una puerta. Va a la derecha.");
    expect(named(front.w, "Nevera").offset).toBe(3275);
    expect(issues(front.w, /door-clearance|blocks-door/).filter((i) => i.itemId === "nevera")).toEqual([]);

    // Ventanas en las dos puntas: la nevera no va, la cocina sí.
    const win = kitchen();
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 200, width: 800, height: 1000, sill: 1000 });
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 3200, width: 700, height: 1000, sill: 1000 });
    const c = buildKitchen(win.w, { ...win.o, appliances: T("fridge") });
    expect(widths(win.w, 0)).toEqual([["Bajo 1", 0, 800], ["Bajo 2", 800, 800], ["Bajo 3", 1600, 800], ["Bajo 4", 2400, 800], ["Bajo 5", 3200, 800]]);
    expect(widths(win.w, 1500).map(([, at, width]) => [at, width])).toEqual([[1000, 733], [1733, 733], [2466, 734]]);
    expect(c.plan.appliances).toEqual([]);
    expect(c.plan.skipped).toEqual([{ type: "fridge", reason: 'Nevera: sin colocar. En las dos puntas, estorba una ventana, una puerta u otro mueble. Ponla en otro muro: clic en el muro y escribe "nevera". O deshaz, ponla primero en este muro y pide la cocina otra vez.' }]);
    expect(issues(win.w, /blocks-window/)).toEqual([]);
  });

  it("nada a medias: el plan no toca el mundo y un error no deja nada", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const all = { ...o, appliances: T("fridge", "dishwasher", "oven") };
    const before = JSON.stringify(w);
    planKitchen(w, all);
    expect(JSON.stringify(w)).toBe(before);
    // El pedido se valida antes de colocar nada.
    expect(() => buildKitchen(w, { ...o, appliances: [{ type: "fridge", width: 2400 }] })).toThrow("Nevera: el ancho va de 500 a 1000 mm; pediste 2400.");
    expect(() => buildKitchen(w, { ...o, appliances: [{ type: "dishwasher", width: 400 }] })).toThrow("Lavavajillas: el ancho va de 450 a 600 mm; pediste 400.");
    expect(() => buildKitchen(w, { ...o, appliances: [{ type: "washer" as never }] })).toThrow('La cocina no acomoda "washer". Acomoda: nevera (fridge), lavavajillas (dishwasher), horno (oven) y estufa de piso (range).');
    expect(JSON.stringify(w)).toBe(before);
    expect(w.items).toHaveLength(0);
    // Primero los muebles, en el orden del plan, y luego los aparatos.
    const { items } = buildKitchen(w, all);
    expect(items.map((i) => i.id)).toEqual(["bajo-lavaplatos", "bajo-1", "bajo-estufa", "bajo-horno", "puente-nevera", "alto-1", "alto-2", "alto-3", "alto-4", "nevera", "lavavajillas", "horno"]);
    // Repetir la orden con la cocina armada: el error de hoy, y no queda nada nuevo.
    const built = JSON.stringify(w);
    expect(() => buildKitchen(w, all)).toThrow("En el muro norte de Cocina no hay un tramo libre de al menos 300 mm. Mueve lo que estorba o escoge otro muro.");
    expect(JSON.stringify(w)).toBe(built);
    // Si un aparato no se puede colocar después de los muebles, tampoco quedan los muebles.
    const broken = kitchen();
    addFixture(broken.w, broken.room.id, "lavaplatos", "north", 1200);
    const real = APPLIANCES.dishwasher.depth;
    APPLIANCES.dishwasher.depth = 100; // ningún electrodoméstico mide menos de 200 mm: placeCabinet lo rechaza
    try { expect(() => buildKitchen(broken.w, { ...broken.o, appliances: T("dishwasher") })).toThrow(/al menos 200 mm/); } finally { APPLIANCES.dishwasher.depth = real; }
    expect(broken.w.items).toHaveLength(0);
    // En un cuarto angosto la nevera se coloca y queda el aviso verdadero de espacio al frente.
    const narrow = kitchen(4000, 2400, 1500);
    buildKitchen(narrow.w, { ...narrow.o, appliances: T("fridge") });
    expect(named(narrow.w, "Nevera").offset).toBe(25);
    expect(checkWorld(narrow.w).map((i) => i.message)).toContain("Frente a Nevera quedan 800 mm hasta el muro de enfrente; para abrir y usar hacen falta 900.");
  });

  it("el horno solo deja abierto el módulo de la estufa, con el gas a la mano", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2900);
    const { plan } = buildKitchen(w, { ...o, appliances: T("oven") });
    expect(widths(w, 0)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo horno", 3200, 600]]);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 3800, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }] });
    expect(named(w, "Bajo estufa").params.doors).toBe(0);
    expect(named(w, "Horno")).toMatchObject({ offset: 3218, elevation: 118 });
    expect(plan.notes.join(" ")).toContain("Queda un remate de 200 mm a 3800 mm de la izquierda");
    // Sobre el "Bajo horno" van altos normales; sobre la estufa, la campana.
    expect(widths(w, 1500)).toEqual([["Alto 1", 0, 650], ["Alto 2", 650, 650], ["Alto 3", 1300, 650], ["Alto 4", 1950, 650], ["Alto 5", 3200, 800]]);
    expect(issues(w, /gas-enclosed|items-overlap/)).toEqual([]);
    expect(issues(w, /missing-connection/).map((i) => i.message)).toEqual([expect.stringMatching(/^Horno no tiene una toma eléctrica/)]);
    // Sin punto de gas ya no queda sin colocar: su mueble es la zona de cocción, con la estufa eléctrica encima (ver kitchen-oven.test.ts). Con estufa de piso sobra.
    const bare = planKitchen(kitchen().w, { ...o, appliances: T("oven") });
    expect(bare.skipped).toEqual([]);
    expect(bare.appliances).toEqual([{ type: "oven", name: "Horno", offset: 3118, elevation: 118, params: { width: 564, height: 600, depth: 550 } }]);
    expect(bare.modules.find((m) => m.role === "oven")).toMatchObject({ name: "Bajo horno", offset: 3100 });
    const both = kitchen();
    addFixture(both.w, both.room.id, "estufa", "north", 2900);
    expect(planKitchen(both.w, { ...both.o, appliances: T("oven", "range") }).skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }]);
  });

  it("respeta el ancho, la punta y el arranque que se piden", () => {
    // Nevera a la derecha en una cocina de 2,4 m sin altos.
    const right = kitchen();
    const a = buildKitchen(right.w, { ...right.o, length: 2400, uppers: false, appliances: [{ type: "fridge", side: "right" }] });
    expect(widths(right.w, 0)).toEqual([["Bajo 1", 0, 550], ["Bajo 2", 550, 550], ["Bajo 3", 1100, 550], ["Nevera", 1675, 700]]);
    expect(named(right.w, "Bajo 3").params.doors).toBe(1);
    expect(text(a.plan).startsWith("Cocina de 2400 mm en el muro norte, desde 0 mm de la izquierda: 3 bajo(s) con mesón corrido y 1 electrodoméstico(s). De izquierda a derecha: Bajo 1 550 · Bajo 2 550 · Bajo 3 550 · Nevera 700.")).toBe(true);
    // La cocina arranca a 200 mm y la nevera va en esa punta.
    const left = kitchen();
    const b = buildKitchen(left.w, { ...left.o, from: 200, appliances: [{ type: "fridge", side: "left" }] });
    expect([b.plan.from, b.plan.length]).toEqual([200, 3800]);
    expect(widths(left.w, 0)).toEqual([["Nevera", 225, 700], ["Bajo 1", 950, 600], ["Bajo 2", 1550, 612], ["Bajo 3", 2162, 612], ["Bajo 4", 2774, 612], ["Bajo 5", 3386, 614]]);
    expect(named(left.w, "Bajo 1").params).toMatchObject({ doors: 1, hingeSide: "right", countertop: { span: 3050 } });
    // Lavavajillas de 45 cm: va del lado contrario a la estufa.
    const slim = kitchen();
    addFixture(slim.w, slim.room.id, "lavaplatos", "north", 1200);
    addFixture(slim.w, slim.room.id, "estufa", "north", 2900);
    buildKitchen(slim.w, { ...slim.o, uppers: false, appliances: [{ type: "dishwasher", width: 450 }] });
    expect(widths(slim.w, 0)).toEqual([["Bajo 1", 0, 350], ["Lavavajillas", 350, 450], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo 3", 3200, 800]]);
    expect(named(slim.w, "Bajo 1").params.countertop).toEqual({ span: 4000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }] });
    // Nevecón de 910: hueco de 960. Y de cada tipo se usa solo el primero de la lista.
    const wide = planKitchen(kitchen().w, { roomId: "cocina", wall: "north", appliances: [{ type: "fridge", width: 910 }, { type: "fridge", width: 500 }] });
    expect(wide.appliances).toEqual([{ type: "fridge", name: "Nevera", offset: 25, elevation: 0, params: { width: 910, height: 1750, depth: 700 } }]);
    expect(wide.modules[0]).toMatchObject({ name: "Bajo 1", offset: 960 });
  });

  it("un aparato que ya estaba no le quita el sitio al lavaplatos ni a la estufa", () => {
    // Nevera en la punta: la holgura de 150 mm cruzaría el lavaplatos con el módulo de la estufa, así que manda la regla de hoy.
    const { w, room, o } = kitchen();
    put(w, "fridge", 0);
    addFixture(w, room.id, "lavaplatos", "north", 1100);
    addFixture(w, room.id, "estufa", "north", 1850);
    const { plan } = buildKitchen(w, o);
    expect(widths(w, 0).slice(0, 3)).toEqual([["Nevera", 0, 700], ["Bajo lavaplatos", 700, 800], ["Bajo estufa", 1550, 600]]);
    expect(plan.notes).toContain("Bajo lavaplatos: queda junto a Nevera. La puerta de ese lado no abre del todo.");
    expect(plan.notes.join(" ")).not.toMatch(/El punto de gas queda encima/);
    expect(issues(w, /gas-enclosed/)).toEqual([]);
    const mirror = kitchen(2400);
    put(mirror.w, "fridge", 1700);
    addFixture(mirror.w, mirror.room.id, "lavaplatos", "north", 1393);
    addFixture(mirror.w, mirror.room.id, "estufa", "north", 490);
    expect(planKitchen(mirror.w, mirror.o).modules.filter((m) => m.role === "sink" || m.role === "stove").map((m) => [m.name, m.offset])).toEqual([["Bajo estufa", 190], ["Bajo lavaplatos", 900]]);

    // Muro más largo que la cocina, con una lavadora a la izquierda del tramo: la fila no se sale del tramo de hoy.
    const long = kitchen(6000);
    put(long.w, "washer", 2500);
    addFixture(long.w, long.room.id, "lavaplatos", "north", 4500);
    const full = planKitchen(long.w, { ...long.o, uppers: false });
    expect([full.from, full.length]).toEqual([3100, 2900]);
    expect(full.modules.find((m) => m.role === "sink")).toMatchObject({ name: "Bajo lavaplatos", offset: 4100 });
    expect(full.notes.join(" ")).not.toMatch(/No hay punto de lavaplatos/);
    const cut = planKitchen(long.w, { ...long.o, uppers: false, length: 2000 });
    expect([cut.from, cut.length]).toEqual([3100, 2000]);
    expect(cut.modules.some((m) => m.role === "sink")).toBe(true);
  });

  it("una estufa de piso ancha que no cabe deja el módulo de la estufa", () => {
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2000);
    const { plan } = buildKitchen(w, { ...o, appliances: [{ type: "range", width: 900 }] });
    expect(widths(w, 0).slice(0, 3)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo estufa", 1700, 600]]);
    expect(plan.appliances).toEqual([]);
    expect(plan.skipped).toEqual([{ type: "range", reason: "Estufa de piso: sin colocar. Pide 900 mm sobre el punto de gas y no caben. Queda el módulo de la estufa." }]);
    expect(plan.notes.join(" ")).not.toMatch(/El punto de gas queda encima/);
    expect(issues(w, /gas-enclosed/)).toEqual([]);
    // Con 760 sí cabe, y corta el mesón.
    const fits = kitchen();
    addFixture(fits.w, fits.room.id, "lavaplatos", "north", 1200);
    addFixture(fits.w, fits.room.id, "estufa", "north", 2000);
    const ok = planKitchen(fits.w, { ...fits.o, appliances: [{ type: "range", width: 760 }] });
    expect(ok.appliances).toEqual([{ type: "range", name: "Estufa de piso", offset: 1620, elevation: 0, params: { width: 760, height: 900, depth: 600 } }]);
    expect(ok.notes).toContain("El mesón va en 2 tramos: 1600 y 1620 mm.");
    expect(() => planKitchen(fits.w, { ...fits.o, appliances: [{ type: "range", width: 1000 }] })).toThrow("Estufa de piso: el ancho va de 500 a 900 mm; pediste 1000.");
  });

  it("al rodear un aparato, el mueble que queda sobre el gas va abierto y el que queda sobre el desagüe, sin repisa", () => {
    // El gas queda en un tramo de 550 mm, donde no cabe el módulo de la estufa.
    const { w, room, o } = kitchen(2850);
    put(w, "washer", 1700);
    addFixture(w, room.id, "estufa", "north", 2650);
    const { plan } = buildKitchen(w, o);
    expect([plan.from, plan.length]).toEqual([0, 2850]);
    expect(widths(w, 0)).toEqual([["Bajo 1", 0, 566], ["Bajo 2", 566, 566], ["Bajo 3", 1132, 568], ["Lavadora", 1700, 600], ["Bajo 4", 2300, 550]]);
    expect(named(w, "Bajo 4").params).toMatchObject({ doors: 0, shelves: 1 });
    expect(named(w, "Bajo 3").params.doors).toBe(2);
    expect(plan.notes).toContain("El punto de gas quedó en un tramo de 550 mm, más corto que el módulo de la estufa: ese mueble va abierto.");
    expect(issues(w, /gas-enclosed/)).toEqual([]);
    // El desagüe queda en un tramo de 700 mm, donde no cabe el módulo del lavaplatos.
    const wet = kitchen(2400);
    put(wet.w, "fridge", 1000);
    addFixture(wet.w, wet.room.id, "lavaplatos", "north", 1906);
    const b = buildKitchen(wet.w, wet.o);
    expect(widths(wet.w, 0)).toEqual([["Bajo 1", 0, 500], ["Bajo 2", 500, 500], ["Nevera", 1000, 700], ["Bajo 3", 1700, 350], ["Bajo 4", 2050, 350]]);
    expect(named(wet.w, "Bajo 3").params).toMatchObject({ doors: 1, hingeSide: "right", shelves: 0 });
    expect(named(wet.w, "Bajo 4").params.shelves).toBe(1);
    expect(b.plan.notes).toContain("El tramo es más corto que el módulo del lavaplatos (800 mm): no lo puse.");
    expect(issues(wet.w, /service-shelf|service-drawers/)).toEqual([]);
    // Y nunca es la cajonera, aunque sea el mueble vecino de la estufa: los cajones chocarían con el sifón.
    const drawers = kitchen();
    put(drawers.w, "range", 300);
    put(drawers.w, "washer", 1600);
    addFixture(drawers.w, drawers.room.id, "lavaplatos", "north", 1250);
    const c = buildKitchen(drawers.w, { ...drawers.o, uppers: false });
    expect(widths(drawers.w, 0)).toEqual([["Bajo 1", 0, 300], ["Estufa de piso", 300, 600], ["Bajo 2", 900, 700], ["Lavadora", 1600, 600], ["Bajo 3", 2200, 600], ["Bajo 4", 2800, 600], ["Bajo 5", 3400, 600]]);
    expect(named(drawers.w, "Bajo 2").params).toMatchObject({ doors: 2, shelves: 0 });
    expect(c.plan.modules.some((m) => m.role === "drawers")).toBe(false);
    expect(issues(drawers.w, /service-shelf|service-drawers/)).toEqual([]);
    // Sin aparatos en la fila, el relleno sigue como hoy: no cambia el resultado de una cocina sin electrodomésticos.
    const plain = kitchen(700);
    addFixture(plain.w, plain.room.id, "lavaplatos", "north", 350);
    expect(planKitchen(plain.w, plain.o).modules[0].params).toMatchObject({ doors: 2, shelves: 1 });
  });

  it("entre dos aparatos que sobresalen el mueble va sin puertas, y lo dice con su propia nota", () => {
    const { w, o } = kitchen();
    put(w, "washer", 1350, 700);
    const { plan } = buildKitchen(w, { ...o, appliances: [{ type: "fridge", side: "left" }] });
    expect(widths(w, 0)).toEqual([["Nevera", 25, 700], ["Bajo 1", 750, 600], ["Lavadora", 1350, 600], ["Bajo 2", 1950, 600], ["Bajo 3", 2550, 725], ["Bajo 4", 3275, 725]]);
    expect(named(w, "Bajo 1").params.doors).toBe(0);
    expect(named(w, "Bajo 1").params.hingeSide).toBeUndefined();
    expect(named(w, "Bajo 2").params).toMatchObject({ doors: 1, hingeSide: "right" });
    // Las dos notas: hay un mueble sin puertas y otros con una sola.
    expect(plan.notes).toEqual(expect.arrayContaining([ONE_DOOR, NO_DOORS]));
    // Si ningún mueble quedó con una sola puerta por la regla, esa nota no sale.
    const end = kitchen(1950);
    put(end.w, "washer", 1350, 700);
    const only = planKitchen(end.w, { ...end.o, uppers: false, appliances: [{ type: "fridge", side: "left" }] });
    expect(only.modules.map((m) => [m.name, m.offset, m.params.width, m.params.doors])).toEqual([["Bajo 1", 750, 600, 0]]);
    expect(only.notes).toContain(NO_DOORS);
    expect(only.notes).not.toContain(ONE_DOOR);
    // Y al revés: junto a un solo aparato, una puerta y solo esa nota.
    const one = planKitchen(kitchen().w, { ...o, appliances: T("fridge") });
    expect(one.notes).toContain(ONE_DOOR);
    expect(one.notes).not.toContain(NO_DOORS);
  });

  it("la nevera nueva no queda junto a una estufa de piso que ya estaba en la punta, fuera de la fila", () => {
    // Estufa de piso de 0 a 600: la fila arranca en 600 y la punta izquierda quedaría a 25 mm de ella.
    const { w, o } = kitchen();
    put(w, "range", 0);
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge") });
    expect([plan.from, plan.length]).toEqual([600, 3400]);
    expect(named(w, "Nevera").offset).toBe(3275);
    expect(plan.notes).toContain("Nevera: a la izquierda, queda a menos de 30 cm de la estufa. Va a la derecha.");
    // En la otra punta pasa igual, aunque la nevera se pida de ese lado.
    const right = kitchen();
    put(right.w, "range", 3400);
    const b = buildKitchen(right.w, { ...right.o, appliances: [{ type: "fridge", side: "right" }] });
    expect(named(right.w, "Nevera").offset).toBe(25);
    expect(b.plan.notes).toContain("Nevera: a la derecha, queda a menos de 30 cm de la estufa. Va a la izquierda.");
    // Con la estufa de piso a un metro de la esquina, dentro de la fila, la nevera sigue yendo lejos de ella.
    const mid = kitchen();
    put(mid.w, "range", 1000);
    buildKitchen(mid.w, { ...mid.o, appliances: T("fridge") });
    expect(named(mid.w, "Nevera").offset).toBe(3275);
    // Y el horno sobra igual con la estufa de piso tocando la fila que con ella adentro.
    for (const at of [0, 1000, 3400]) {
      const oven = kitchen();
      put(oven.w, "range", at);
      expect(planKitchen(oven.w, { ...oven.o, appliances: T("oven") }).skipped, `estufa de piso en ${at}`).toEqual([{ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }]);
    }
  });

  it("la nevera nueva no tapa un interruptor: va a la otra punta y lo dice", () => {
    const { w, room, o } = kitchen();
    addPoint(w, room.id, { kind: "switch", wall: "north", offset: 300 });
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge") });
    expect(named(w, "Nevera").offset).toBe(3275);
    expect(plan.notes).toContain("Nevera: a la izquierda, taparía un interruptor. Va a la derecha.");
    expect(issues(w, /point-covered/)).toEqual([]);
    // Con interruptor en las dos puntas no se coloca, y la cocina sale.
    const none = kitchen();
    for (const offset of [300, 3700]) addPoint(none.w, none.room.id, { kind: "switch", wall: "north", offset });
    const c = planKitchen(none.w, { ...none.o, appliances: T("fridge") });
    expect(c.appliances).toEqual([]);
    expect(c.skipped).toEqual([{ type: "fridge", reason: 'Nevera: sin colocar. En las dos puntas, taparía un interruptor. Ponla en otro muro: clic en el muro y escribe "nevera". O deshaz, ponla primero en este muro y pide la cocina otra vez.' }]);
    // Una toma detrás de la nevera no estorba: es la suya.
    const outlet = kitchen();
    addPoint(outlet.w, outlet.room.id, { kind: "outlet", wall: "north", offset: 300, height: 1100 });
    const d = planKitchen(outlet.w, { ...outlet.o, appliances: T("fridge") });
    expect(d.appliances.map((a) => a.offset)).toEqual([25]);
    expect(d.notes.join(" ")).not.toMatch(/interruptor/);
  });

  it("con un aparato ya puesto que recorta la fila, la nota del largo dice el largo que quedó", () => {
    // Lavadora de 2300 a 2900: la cocina de 3 m se queda en 2300.
    const { w, o } = kitchen();
    put(w, "washer", 2300);
    const cut = planKitchen(w, { ...o, uppers: false, length: 3000 });
    expect([cut.from, cut.length]).toEqual([0, 2300]);
    expect(cut.notes[0]).toBe("Pediste 3000 mm y el tramo libre da 2300: la cocina quedó de 2300 mm.");
    // Lavadora en la punta derecha: da igual que lo pedido pase o no del muro.
    for (const length of [5000, 3800]) {
      const end = kitchen();
      put(end.w, "washer", 3400);
      const plan = planKitchen(end.w, { ...end.o, uppers: false, length });
      expect(plan.length, `largo ${length}`).toBe(3400);
      expect(plan.notes[0], `largo ${length}`).toBe(`Pediste ${length} mm y el tramo libre da 3400: la cocina quedó de 3400 mm.`);
    }
    // Si el largo pedido cabe, no hay nota.
    const fits = kitchen();
    put(fits.w, "washer", 3400);
    expect(planKitchen(fits.w, { ...fits.o, uppers: false, length: 3400 }).notes.join(" ")).not.toMatch(/Pediste/);
  });

  it("si el arranque pedido cae junto a un aparato y después no queda tramo, lo dice sin medidas absurdas", () => {
    // Nevera de 3300 a 4000 y arranque en 3100: la fila saltaría la nevera y no queda muro.
    const { w, o } = kitchen();
    put(w, "fridge", 3300);
    expect(() => planKitchen(w, { ...o, from: 3100 })).toThrow("En el muro norte de Cocina no hay un tramo libre de al menos 300 mm a partir de 3100 mm. Mueve lo que estorba o escoge otro muro.");
    // Ventana baja de 2000 a 3200 con una lavadora delante: después de la lavadora tampoco hay tramo.
    const win = kitchen();
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 2000, width: 1200, height: 1000, sill: 850 });
    put(win.w, "washer", 2100);
    expect(() => planKitchen(win.w, { ...win.o, from: 1850 })).toThrow("En el muro norte de Cocina no hay un tramo libre de al menos 300 mm a partir de 1850 mm. Mueve lo que estorba o escoge otro muro.");
    // Sin aparatos el error es el de siempre.
    expect(() => planKitchen(kitchen().w, { ...o, from: 3800 })).toThrow("Una cocina de 200 mm no da ni para un módulo de 300.");
  });

  it("no pone altos pegados encima de una nevera baja que ya estaba", () => {
    // Nevera de 1,5 m de alto: llega justo a la altura de los altos.
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 800);
    addFixture(w, room.id, "estufa", "north", 3300);
    placeCabinet(w, { roomId: room.id, wall: "north", offset: 1800, params: { width: 700, height: 1500, depth: 700 }, appliance: { type: "fridge" } });
    buildKitchen(w, o);
    expect(widths(w, 1500)).toEqual([["Alto 1", 0, 600], ["Alto 2", 600, 600], ["Alto 3", 1200, 600], ["Alto 4", 2500, 500], ["Alto 5", 3600, 400]]);
    // Una nevera pequeña bajo el mesón no les quita el sitio.
    const low = kitchen();
    placeCabinet(low.w, { roomId: low.room.id, wall: "north", offset: 1800, params: { width: 600, height: 850, depth: 600 }, appliance: { type: "fridge" } });
    buildKitchen(low.w, low.o);
    expect(widths(low.w, 1500).map(([, at, width]) => [at, width])).toEqual([[0, 800], [800, 800], [1600, 800], [2400, 800], [3200, 800]]);
  });

  it("el mesón en tres tramos se dice con comas", () => {
    const { w, o } = kitchen();
    put(w, "fridge", 1200);
    put(w, "range", 2600);
    const plan = planKitchen(w, { ...o, uppers: false });
    expect(plan.notes).toContain("El mesón va en 3 tramos: 1200, 700 y 800 mm.");
  });

  it("la nevera va en la punta del lavaplatos aunque el desagüe quede cerca de una lavadora que está en medio", () => {
    // Lavadora de 900 a 1500 y desagüe en 1600: el módulo del lavaplatos queda a 775 mm de la nevera.
    const { w, room, o } = kitchen();
    put(w, "washer", 900);
    addFixture(w, room.id, "lavaplatos", "north", 1600);
    const { plan } = buildKitchen(w, { ...o, uppers: false, appliances: T("fridge") });
    expect(widths(w, 0)[0]).toEqual(["Nevera", 25, 700]);
    expect(named(w, "Bajo lavaplatos").offset).toBe(1500);
    expect(plan.notes.join(" ")).not.toMatch(/muy cerca del lavaplatos/);
    expect(issues(w, /items-overlap|service-/)).toEqual([]);
    expect(issues(w, /motion-collision/).filter((i) => /choca con Nevera/.test(i.message))).toEqual([]);
  });

  it("el lavavajillas no se monta sobre el módulo de la estufa", () => {
    // Lavaplatos de 800 a 1600 y estufa de 1700 a 2300: entre los dos solo hay 100 mm.
    const { w, room, o } = kitchen();
    addFixture(w, room.id, "lavaplatos", "north", 1200);
    addFixture(w, room.id, "estufa", "north", 2000);
    // Del lado de la estufa no cabe; del otro, va en la punta con su costado de remate, sin tocar la estufa.
    const { plan } = buildKitchen(w, { ...o, uppers: false, appliances: T("dishwasher") });
    expect(issues(w, /items-overlap/)).toEqual([]);
    expect(plan.skipped).toEqual([]);
    expect(plan.appliances.map((a) => [a.type, a.offset])).toEqual([["dishwasher", 200]]);
    expect(widths(w, 0).slice(0, 4)).toEqual([["Costado de remate", 182, 18], ["Lavavajillas", 200, 600], ["Bajo lavaplatos", 800, 800], ["Bajo estufa", 1700, 600]]);
  });

  it("el punto detrás de una lavadora en medio de la fila no es el del lavaplatos", () => {
    const { w, room, o } = kitchen();
    put(w, "washer", 1500);
    addFixture(w, room.id, "lavadora", "north", 1800);
    addFixture(w, room.id, "lavaplatos", "north", 3000);
    buildKitchen(w, { ...o, uppers: false });
    expect(widths(w, 0)).toContainEqual(["Bajo lavaplatos", 2600, 800]);
  });

  it("un aparato ya puesto en la punta derecha queda fuera de la fila", () => {
    const { w, o } = kitchen();
    put(w, "fridge", 3300);
    const plan = planKitchen(w, { ...o, uppers: false });
    expect([plan.from, plan.length, plan.appliances]).toEqual([0, 3300, []]);
  });

  it("un aviso que ya estaba en otro cuarto no descarta la nevera", () => {
    const { w, o } = kitchen();
    const other = addRoom(w, { name: "Alcoba", width: 3000, depth: 3000, height: 2400, origin: [6000, 0] });
    addOpening(w, other.id, { wall: "south", type: "door", offset: 100, width: 800, height: 2050 });
    placeCabinet(w, { roomId: other.id, wall: "south", offset: 0, params: { width: 600, height: 900, depth: 300 } });
    expect(checkWorld(w).map((i) => i.code)).toContain("blocks-door");
    const { plan } = buildKitchen(w, { ...o, uppers: false, appliances: T("fridge") });
    expect(plan.skipped).toEqual([]);
    expect(widths(w, 0).filter(([name]) => name === "Nevera")).toEqual([["Nevera", 25, 700]]);
  });
});
