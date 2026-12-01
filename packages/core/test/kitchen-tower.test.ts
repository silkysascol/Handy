import { describe, expect, it } from "vitest";
import {
  addFixture, addOpening, addPoint, addRoom, buildKitchen, checkWorld, createWorld, describeKitchen, housed, mergedModel, placeCabinet, planKitchen, runCommand,
  type ElectricPoint, type KitchenApplianceOption, type KitchenOptions, type KitchenPlan, type Selection, type World,
} from "../src/index.js";

/** Cuarto "Cocina" con el muro norte libre, y las opciones de la orden sobre ese muro. `sink` pone el punto de lavaplatos y `gas` el de la estufa. */
function kitchen(opts: { width?: number; depth?: number; height?: number; sink?: number; gas?: number } = {}) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width: opts.width ?? 4000, depth: opts.depth ?? 3000, height: opts.height ?? 2400 });
  if (opts.sink !== undefined) addFixture(w, room.id, "lavaplatos", "north", opts.sink);
  if (opts.gas !== undefined) addFixture(w, room.id, "estufa", "north", opts.gas);
  return { w, room, o: { roomId: room.id, wall: "north" } as KitchenOptions, north: { kind: "wall", roomId: room.id, wall: "north" } as Selection };
}
const TOWER: KitchenApplianceOption = { type: "oven", tower: true };
const FRIDGE: KitchenApplianceOption = { type: "fridge" };
/** La fila del piso, de izquierda a derecha: nombre, arranque y ancho. La torre sale por su caja de abajo; el horno va dentro y no se lista. Arriba, los altos, el puente y la caja alta de la torre. */
const row = (w: World) => w.items.filter((i) => i.wall === "north" && i.elevation === 0).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const uppers = (w: World) => w.items.filter((i) => i.elevation >= 1380).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
const issues = (w: World, code: RegExp) => checkWorld(w).filter((i) => code.test(i.code));
/** Las cajas de la torre en el plan: nombre, arranque, altura del piso y alto. */
const boxes = (plan: KitchenPlan) => plan.modules.filter((m) => m.role === "tower").map((m) => [m.name, m.offset, m.elevation, m.params.height]);
const towerAt = (plan: KitchenPlan) => plan.modules.find((m) => m.role === "tower")?.offset;
const CUT = "Torre de horno: al fondo de la caja del horno se le hace un recorte para el enchufe y la ventilación. La torre se fija al muro para que no se vuelque.";
const NO_GAS = "Torre de horno: no hay punto de gas, así que la estufa es eléctrica o de inducción. Va sobre cualquier bajo de 600 o más: la cocina no le marca sitio.";
const LOW = 'Si te sirve el horno bajo el mesón, deshaz y pide la cocina "con horno", sin torre.';
/** Los avisos con los que la torre nunca debe nacer. */
const NEVER = /items-overlap|point-covered|blocks-window|blocks-door|hits-block|gas-enclosed/;

describe("horno de torre: tres cajas apiladas junto a la nevera, con el horno a la altura de la vista", () => {
  it("escenario de referencia: nevera, torre y luego los muebles, con el lavaplatos y la estufa sobre sus puntos", () => {
    const { w, north } = kitchen();
    runCommand(w, north, "punto de lavaplatos a 1,6 m de la izquierda");
    runCommand(w, north, "punto de gas a 3,2 m de la izquierda");
    const r = runCommand(w, north, "cocina con nevera y horno de torre");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Torre · bajo", 750, 600], ["Bajo lavaplatos", 1350, 800], ["Cajonera de cocina", 2150, 750], ["Bajo estufa", 2900, 600], ["Bajo 1", 3500, 500]]);
    // Las tres cajas, una sobre otra: 0 a 720, 720 a 1380 y 1380 a 2200, la tapa de los altos.
    const low = named(w, "Torre · bajo"), mid = named(w, "Torre · horno"), high = named(w, "Torre · alto"), oven = named(w, "Horno");
    expect([low, mid, high].map((i) => [i.offset, i.elevation, i.params.width, i.params.height, i.params.depth])).toEqual([[750, 0, 600, 720, 600], [750, 720, 600, 660, 600], [750, 1380, 600, 820, 600]]);
    // Junto a la nevera, que sale 100 mm más, las cajas con puertas llevan una sola, con la bisagra del otro lado: abre entera.
    expect(low.params).toMatchObject({ plinthHeight: 100, doors: 1, hingeSide: "right", shelves: 1, joinery: "minifix" });
    expect(mid.params).toMatchObject({ doors: 0, shelves: 0, joinery: "minifix" });
    expect(high.params).toMatchObject({ doors: 1, hingeSide: "right", shelves: 1, joinery: "minifix" });
    expect(checkWorld(w).filter((i) => i.code === "motion-collision" && /^Torre/.test(i.message))).toEqual([]);
    for (const i of [low, mid, high]) expect(i.params.countertop ?? i.params.underCountertop).toBeUndefined();
    // El horno, de 564 x 600, dentro de la caja del medio, a 738 del piso: empotrado, no solapado.
    expect(oven).toMatchObject({ kind: "appliance", appliance: { type: "oven" }, offset: 768, elevation: 738, params: { width: 564, height: 600, depth: 550 } });
    expect(housed(oven, mid)).toBe(true);
    // El módulo del lavaplatos sobre su desagüe y el de la estufa sobre el gas.
    const sink = named(w, "Bajo lavaplatos"), stove = named(w, "Bajo estufa");
    expect(sink.offset <= 1600 && sink.offset + sink.params.width >= 1600).toBe(true);
    expect(stove.offset <= 3200 && stove.offset + stove.params.width >= 3200).toBe(true);
    // El puente sobre la nevera, y ningún alto sobre la torre: empiezan donde ella termina.
    expect(uppers(w)).toEqual([["Puente nevera", 0, 750], ["Torre · alto", 750, 600], ["Alto 1", 1350, 600], ["Alto 2", 1950, 475], ["Alto 3", 2425, 475], ["Alto 4", 3500, 500]]);
    expect(named(w, "Alto 1").params).toMatchObject({ doors: 1, hingeSide: "right" });
    // El mesón arranca después de la torre.
    expect(sink.params.countertop).toEqual({ span: 2650, cutouts: [{ kind: "sink", x: 50, y: 50, width: 730, depth: 440 }, { kind: "cooktop", x: 1570, y: 50, width: 560, depth: 490 }] });
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s), 1 torre y 5 alto(s). De izquierda a derecha: Nevera 700 · Torre de horno 600 (con Horno) · Bajo lavaplatos 800 · Cajonera de cocina 750 · Bajo estufa 600 · Bajo 1 500. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 475 · Alto 3 475 · Alto 4 500.")).toBe(true);
    expect(r.message).toContain(CUT);
    expect(r.message).toContain("Junto a un aparato que sobresale o a la torre, el mueble lleva una sola puerta que abre hacia el otro lado.");
    expect(r.message).toContain("Falta por conectar: Nevera (una toma eléctrica); Horno (una toma eléctrica).");
    // Con punto de gas no va la nota de la estufa eléctrica, ni la de siempre del horno bajo, ni la de "se pone aparte".
    expect(r.message).not.toContain(NO_GAS);
    expect(r.message).not.toMatch(/Bajo horno|Lo demás se pone aparte/);
    expect(issues(w, NEVER)).toEqual([]);
    // Las cajas entran al despiece como cualquier mueble; el horno no.
    expect(mergedModel(w).panels.filter((p) => p.name.startsWith("Torre · ")).length).toBeGreaterThan(0);
    expect(mergedModel(w).panels.some((p) => p.name.startsWith("Horno"))).toBe(false);
  });

  it("sin nevera va en la punta más lejana del lavaplatos; sin lavaplatos, a la derecha", () => {
    const left = kitchen({ sink: 1200 });
    expect(towerAt(buildKitchen(left.w, { ...left.o, appliances: [TOWER] }).plan)).toBe(3400);
    expect(row(left.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 600], ["Bajo 3", 2200, 600], ["Bajo 4", 2800, 600], ["Torre · bajo", 3400, 600]]);
    const right = kitchen({ sink: 3000 });
    expect(towerAt(planKitchen(right.w, { ...right.o, appliances: [TOWER] }))).toBe(0);
    const bare = kitchen();
    const { plan } = buildKitchen(bare.w, { ...bare.o, appliances: [TOWER] });
    expect(row(bare.w)).toEqual([["Bajo 1", 0, 680], ["Bajo 2", 680, 680], ["Bajo 3", 1360, 680], ["Bajo 4", 2040, 680], ["Bajo 5", 2720, 680], ["Torre · bajo", 3400, 600]]);
    expect(uppers(bare.w).map((u) => u[0])).not.toContain("Alto 6");
    expect(named(bare.w, "Alto 5")).toMatchObject({ offset: 2800, params: { width: 600, doors: 1 } });
    expect(describeKitchen(plan)[1]).toBe("De izquierda a derecha: Bajo 1 680 · Bajo 2 680 · Bajo 3 680 · Bajo 4 680 · Bajo 5 680 · Torre de horno 600 (con Horno).");
    // Sin punto de gas, la nota corta de la estufa eléctrica; y no hay hueco de campana.
    expect(plan.notes).toEqual(expect.arrayContaining([CUT, NO_GAS]));
    expect(plan.notes.join(" ")).not.toMatch(/campana/);
  });

  it("con la nevera a la derecha la torre va a su izquierda, y los altos juntos", () => {
    const { w, o } = kitchen({ sink: 1600 });
    const { plan } = buildKitchen(w, { ...o, appliances: [{ type: "fridge", side: "right" }, TOWER] });
    expect(row(w)).toEqual([["Bajo 1", 0, 600], ["Bajo 2", 600, 600], ["Bajo lavaplatos", 1200, 800], ["Bajo 3", 2000, 650], ["Torre · bajo", 2650, 600], ["Nevera", 3275, 700]]);
    expect(uppers(w).slice(-3)).toEqual([["Alto 4", 2050, 600], ["Torre · alto", 2650, 600], ["Puente nevera", 3250, 750]]);
    expect(named(w, "Alto 4").params).toMatchObject({ doors: 1 });
    expect(named(w, "Alto 4").params.hingeSide).toBeUndefined();
    expect(plan.skipped).toEqual([]);
  });

  it("sin altos, o en un cuarto donde no caben, la torre termina en 1380", () => {
    const flat = kitchen();
    const { plan } = buildKitchen(flat.w, { ...flat.o, uppers: false, appliances: [FRIDGE, TOWER] });
    expect(boxes(plan)).toEqual([["Torre · bajo", 750, 0, 720], ["Torre · horno", 750, 720, 660]]);
    expect(uppers(flat.w)).toEqual([]);
    expect(describeKitchen(plan)[0]).toBe("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s) y 1 torre.");
    const low = kitchen({ height: 2100, sink: 1600 });
    const r = runCommand(low.w, low.north, "cocina con nevera y horno de torre");
    expect(r.ok, r.message).toBe(true);
    expect(boxes(planKitchen(kitchen({ height: 2100, sink: 1600 }).w, { ...low.o, appliances: [FRIDGE, TOWER] }))).toEqual([["Torre · bajo", 750, 0, 720], ["Torre · horno", 750, 720, 660]]);
    expect(named(low.w, "Horno")).toMatchObject({ offset: 768, elevation: 738 });
    expect(r.message).toContain("El cuarto mide 2100 mm de alto: no caben muebles altos a 1500 mm.");
    // Un cuarto más bajo que la torre: no se coloca, y el motivo lo dice.
    const tiny = kitchen({ height: 1300 });
    const short = planKitchen(tiny.w, { ...tiny.o, appliances: [TOWER] });
    expect(short.skipped).toEqual([{ type: "oven", reason: `Horno de torre: sin colocar. La torre mide 1380 mm de alto y el cuarto 1300. ${LOW}` }]);
    expect(short.modules.some((m) => m.role === "tower")).toBe(false);
  });

  it("si una ventana ocupa el sitio, prueba la otra punta; si estorba en las dos, no se coloca y dice por qué", () => {
    // Una ventana alta justo sobre el sitio junto a la nevera: la torre va a la otra punta.
    const { w, room, o } = kitchen({ sink: 1600, gas: 3200 });
    addOpening(w, room.id, { wall: "north", type: "window", offset: 800, width: 500, height: 600, sill: 1500 });
    const { plan } = buildKitchen(w, { ...o, appliances: [FRIDGE, TOWER] });
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Bajo 1", 750, 450], ["Bajo lavaplatos", 1200, 800], ["Cajonera de cocina", 2000, 800], ["Bajo estufa", 2800, 600], ["Torre · bajo", 3400, 600]]);
    expect(plan.notes).toContain("Torre de horno: a la izquierda, estorba una ventana, una puerta u otro mueble. Va a la derecha.");
    expect(issues(w, NEVER)).toEqual([]);
    // Ventanas en las dos puntas: la cocina sale como sin horno, con el motivo y la pista del horno bajo.
    const both = kitchen();
    addOpening(both.w, both.room.id, { wall: "north", type: "window", offset: 300, width: 1000, height: 1000, sill: 1100 });
    addOpening(both.w, both.room.id, { wall: "north", type: "window", offset: 2700, width: 1000, height: 1000, sill: 1100 });
    const p = planKitchen(both.w, { ...both.o, appliances: [TOWER] }), none = planKitchen(both.w, both.o);
    expect(p.skipped).toEqual([{ type: "oven", reason: `Horno de torre: sin colocar. En las dos puntas, estorba una ventana, una puerta u otro mueble. ${LOW}` }]);
    expect([p.modules, p.appliances, p.points]).toEqual([none.modules, none.appliances, none.points]);
    // No se cambia a horno bajo por su cuenta.
    expect(p.modules.some((m) => m.role === "oven")).toBe(false);
  });

  it("no tapa puntos: ni agua, ni gas, ni tomas; y no deja sin sitio al lavaplatos ni a la estufa", () => {
    // Una toma baja en la punta derecha: va a la izquierda.
    const plug = kitchen();
    addPoint(plug.w, plug.room.id, { kind: "outlet", wall: "north", offset: 3700, height: 300 });
    const p1 = planKitchen(plug.w, { ...plug.o, appliances: [TOWER] });
    expect(towerAt(p1)).toBe(0);
    expect(p1.notes).toContain("Torre de horno: a la derecha, taparía una toma. Va a la izquierda.");
    // Una toma detrás del horno sí sirve: es la suya, y la caja lleva su recorte.
    const own = kitchen();
    addPoint(own.w, own.room.id, { kind: "outlet", wall: "north", offset: 3700, height: 1000 });
    buildKitchen(own.w, { ...own.o, appliances: [TOWER] });
    expect(named(own.w, "Torre · horno").offset).toBe(3400);
    expect(issues(own.w, /point-covered|missing-connection/)).toEqual([]);
    // El punto de agua junto a la nevera: la torre no va encima, va a la otra punta.
    const wet = kitchen({ sink: 1100 });
    const p2 = planKitchen(wet.w, { ...wet.o, appliances: [FRIDGE, TOWER] });
    expect(towerAt(p2)).toBe(3400);
    expect(p2.notes).toContain("Torre de horno: a la izquierda, quedaría encima de un punto de agua o de gas. Va a la derecha.");
    // Junto a la nevera, la torre correría el lavaplatos hasta encima del gas: el módulo de la estufa no saldría. Va a la otra punta.
    const tight = kitchen({ width: 3700, sink: 1700, gas: 2400 });
    const p3 = planKitchen(tight.w, { ...tight.o, appliances: [FRIDGE, TOWER] }), alone = planKitchen(tight.w, { ...tight.o, appliances: [FRIDGE] });
    expect(towerAt(p3)).toBe(3100);
    expect(p3.notes).toContain("Torre de horno: a la izquierda, deja sin sitio el módulo de la estufa. Va a la derecha.");
    for (const role of ["sink", "stove"]) expect(p3.modules.find((m) => m.role === role)).toEqual(alone.modules.find((m) => m.role === role));
  });

  it("reglas de la punta: el lavaplatos, el margen de los puntos, el empate, la holgura junto a la nevera y el orden del plan", () => {
    // La torre a la izquierda dejaría 700 mm, y el módulo del lavaplatos pide 800: no va ahí. A la derecha taparía el agua. No se coloca, y el lavaplatos se queda.
    const narrow = kitchen({ width: 1300, sink: 1000 });
    const p1 = planKitchen(narrow.w, { ...narrow.o, appliances: [TOWER] });
    expect(p1.skipped).toEqual([{ type: "oven", reason: `Horno de torre: sin colocar. A la izquierda, deja sin sitio el módulo del lavaplatos. A la derecha, quedaría encima de un punto de agua o de gas. ${LOW}` }]);
    expect(p1.modules.find((m) => m.role === "sink")).toMatchObject({ offset: 500, params: { width: 800 } });
    // Un punto de agua a 30 mm por fuera del borde de la torre también la estorba: el margen es de 40 a cada lado.
    const wet = kitchen({ sink: 1600 });
    addPoint(wet.w, wet.room.id, { kind: "water", wall: "north", offset: 3370, height: 1200 });
    const p2 = planKitchen(wet.w, { ...wet.o, appliances: [TOWER] });
    expect(towerAt(p2)).toBe(0);
    expect(p2.notes).toContain("Torre de horno: a la derecha, quedaría encima de un punto de agua o de gas. Va a la izquierda.");
    // Encima de la torre cuenta hasta 60 mm por arriba: un punto de agua a 2230 del piso, sobre su tapa de 2200, también la estorba.
    const high = kitchen({ sink: 1600 });
    addPoint(high.w, high.room.id, { kind: "water", wall: "north", offset: 3700, height: 2230 });
    const p3 = planKitchen(high.w, { ...high.o, appliances: [TOWER] });
    expect(towerAt(p3)).toBe(0);
    expect(p3.notes).toContain("Torre de horno: a la derecha, quedaría encima de un punto de agua o de gas. Va a la izquierda.");
    // El lavaplatos justo al centro: las dos puntas quedan igual de lejos, y va a la derecha.
    const mid = kitchen({ sink: 2000 });
    expect(towerAt(planKitchen(mid.w, { ...mid.o, appliances: [TOWER] }))).toBe(3400);
    // La punta lejana se mide desde el módulo del lavaplatos, no desde el desagüe: una nevera que ya estaba lo corre a la izquierda del centro.
    const moved = kitchen({ sink: 2100 });
    placeCabinet(moved.w, { roomId: moved.room.id, wall: "north", offset: 2200, elevation: 0, name: "Nevera", params: { width: 500, height: 1500, depth: 700 }, appliance: { type: "fridge" } });
    const pm = planKitchen(moved.w, { ...moved.o, appliances: [TOWER] });
    expect(pm.modules.find((m) => m.role === "sink")!.offset).toBe(1400);
    expect(towerAt(pm)).toBe(3400);
    // Junto a la nevera, la torre no sobresale: el lavaplatos va pegado a ella, sin la holgura de 125 que deja junto a la nevera.
    const press = kitchen({ sink: 1700 });
    const p4 = planKitchen(press.w, { ...press.o, appliances: [FRIDGE, TOWER] });
    expect(towerAt(p4)).toBe(750);
    expect(p4.modules.find((m) => m.role === "sink")!.offset).toBe(1350);
    // Una nevera que ya estaba en la punta derecha: ahí ya hay otro aparato, y la torre va a la izquierda.
    const old = kitchen();
    placeCabinet(old.w, { roomId: old.room.id, wall: "north", offset: 3200, elevation: 0, name: "Nevera", params: { width: 500, height: 1500, depth: 700 }, appliance: { type: "fridge" } });
    const p5 = planKitchen(old.w, { ...old.o, appliances: [TOWER] });
    expect(towerAt(p5)).toBe(0);
    expect(p5.notes).toContain("Torre de horno: a la derecha, ya hay otro aparato. Va a la izquierda.");
    // Una secadora enfrente, en un cuarto de 1,6 m: frente a la puerta del horno quedan menos de 800 mm. El ensayo cuenta la nevera nueva, que ya tenía ese aviso.
    const front = kitchen({ depth: 1600 });
    placeCabinet(front.w, { roomId: front.room.id, wall: "south", offset: 2650, elevation: 0, name: "Secadora", params: { width: 700, height: 900, depth: 600 }, appliance: { type: "dryer" } });
    const p6 = planKitchen(front.w, { ...front.o, appliances: [FRIDGE, TOWER] });
    expect(towerAt(p6)).toBe(3400);
    expect(p6.notes).toContain("Torre de horno: a la izquierda, algo quedaría a menos de 800 mm de la puerta del horno. Va a la derecha.");
    // Las cajas de la torre entran en su sitio de la fila, de izquierda a derecha; los altos van después.
    const at = p4.modules.filter((m) => m.role !== "upper").map((m) => m.offset);
    expect(at).toEqual(at.slice().sort((a, b) => a - b));
  });

  it("en un muro corto donde no cabe, no se coloca y el motivo lo dice", () => {
    const { w, o } = kitchen({ width: 1300 });
    const { plan } = buildKitchen(w, { ...o, appliances: [FRIDGE, TOWER] });
    expect(plan.skipped).toEqual([{ type: "oven", reason: `Horno de torre: sin colocar. La torre pide 600 mm y un mueble de 300 a su lado, y junto a la nevera quedan 550 mm. ${LOW}` }]);
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Bajo 1", 750, 550]]);
    expect(w.items.some((i) => i.name === "Horno" || i.name.startsWith("Torre"))).toBe(false);
    const alone = planKitchen(kitchen({ width: 800 }).w, { ...o, appliances: [TOWER] });
    expect(alone.skipped[0].reason).toBe(`Horno de torre: sin colocar. La torre pide 600 mm y un mueble de 300 a su lado, y quedan 800 mm. ${LOW}`);
  });

  it("con tomas: la del horno va detrás de él, a 1000 del piso y en el eje de la torre, sin quedar tapada", () => {
    const { w, room, north } = kitchen({ sink: 1600, gas: 3200 });
    const r = runCommand(w, north, "cocina con nevera, lavavajillas, horno de torre y tomas");
    expect(r.ok, r.message).toBe(true);
    const plug = room.points!.find((p) => p.name === "Toma · horno")!;
    expect(plug).toMatchObject({ kind: "outlet", wall: "north", offset: 1050, height: 1000, gfci: true });
    expect(r.message).toContain("horno a 1050 y 1000");
    expect(issues(w, NEVER)).toEqual([]);
    expect(issues(w, /missing-connection/)).toEqual([]);
    // Sobre la torre no van tomas de mesón: no tiene mesón.
    for (const p of room.points!.filter((x) => x.name === "Toma · mesón")) expect(p.offset! < 750 || p.offset! > 1350).toBe(true);
    // Solo avisos de los de cualquier alto en las cajas: no perforar sobre la vertical de su toma, y nada más: junto a la nevera las puertas ya no rozan.
    const ids = new Set(w.items.filter((i) => i.name.startsWith("Torre · ") || i.name === "Horno").map((i) => i.id));
    expect([...new Set(checkWorld(w).filter((i) => ids.has(i.itemId!)).map((i) => i.code))].sort()).toEqual(["drill-band"]);
  });

  it("con gas, el módulo de la estufa sale como hoy; con lavavajillas, va junto al lavaplatos en lo que queda", () => {
    const gas = kitchen({ sink: 1600, gas: 3200 });
    const plain = planKitchen(gas.w, { ...gas.o, appliances: [FRIDGE] }), tower = planKitchen(gas.w, { ...gas.o, appliances: [FRIDGE, TOWER] });
    expect(tower.modules.find((m) => m.role === "stove")).toEqual(plain.modules.find((m) => m.role === "stove"));
    expect(tower.modules.some((m) => m.role === "oven")).toBe(false);
    const { w, o } = kitchen({ sink: 1600 });
    const { plan } = buildKitchen(w, { ...o, appliances: [FRIDGE, { type: "dishwasher" }, TOWER] });
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Torre · bajo", 750, 600], ["Bajo lavaplatos", 1350, 800], ["Lavavajillas", 2150, 600], ["Bajo 1", 2750, 625], ["Bajo 2", 3375, 625]]);
    expect(plan.skipped).toEqual([]);
    expect(plan.notes).toContain(NO_GAS);
  });

  it("el puente de la nevera junto a la torre lleva una sola puerta, que abre hacia el otro lado, si mide 600 o menos", () => {
    const bridge = (plan: KitchenPlan) => plan.modules.find((m) => m.name === "Puente nevera")!;
    const knocks = (w: World) => checkWorld(w).filter((i) => i.code === "motion-collision" && /^Puente nevera/.test(i.message) && /Torre/.test(i.message));
    // Nevera de 55 cm a la izquierda: el puente mide 600 y la torre le queda a la derecha. La bisagra va a la izquierda.
    const left = kitchen({ sink: 1600 });
    const pl = buildKitchen(left.w, { ...left.o, appliances: [{ type: "fridge", width: 550 }, TOWER] }).plan;
    expect(bridge(pl)).toMatchObject({ offset: 0, params: { width: 600, doors: 1 } });
    expect(bridge(pl).params.hingeSide).toBeUndefined();
    expect(knocks(left.w)).toEqual([]);
    // A la derecha, la torre le queda a la izquierda: la bisagra va a la derecha.
    const right = kitchen({ sink: 1600 });
    const pr = buildKitchen(right.w, { ...right.o, appliances: [{ type: "fridge", width: 550, side: "right" }, TOWER] }).plan;
    expect(bridge(pr)).toMatchObject({ offset: 3400, params: { width: 600, doors: 1, hingeSide: "right" } });
    expect(knocks(right.w)).toEqual([]);
    // Si ningún otro alto queda junto a la torre, la nota la trae el puente.
    const win = kitchen({ sink: 2000 });
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 1200, width: 2800, height: 800, sill: 1300 });
    const pw = planKitchen(win.w, { ...win.o, appliances: [{ type: "fridge", width: 550 }, TOWER] });
    expect(pw.modules.filter((m) => m.role === "upper").map((m) => [m.name, m.params.doors])).toEqual([["Puente nevera", 1]]);
    expect(pw.notes).toContain("Junto a un aparato que sobresale o a la torre, el mueble lleva una sola puerta que abre hacia el otro lado.");
    // Más ancho que 600 no cabe en una puerta: lleva sus dos, y la del lado de la torre no abre del todo. El aviso lo dice.
    const wide = kitchen({ sink: 1600 });
    expect(bridge(buildKitchen(wide.w, { ...wide.o, appliances: [FRIDGE, TOWER] }).plan).params.doors).toBe(2);
    expect(knocks(wide.w).length).toBe(1);
  });

  it("sin gas, la nota no promete un bajo de 600 para la estufa si la fila no dejó ninguno", () => {
    const SHORT = 'Torre de horno: no hay punto de gas, así que la estufa es eléctrica o de inducción. En esta cocina no queda un bajo de 600 o más para ella. Para darle sitio, deshaz y pide la cocina más larga, o "con horno", sin torre: la estufa va sobre el mueble del horno.';
    // Un muro de 1,1 m: el único bajo mide 500.
    const one = kitchen();
    const r1 = runCommand(one.w, one.north, "cocina de 1,1 m con horno de torre");
    expect(row(one.w)).toEqual([["Bajo 1", 0, 500], ["Torre · bajo", 500, 600]]);
    expect(r1.message).toContain(SHORT);
    expect(r1.message).not.toContain(NO_GAS);
    // Con nevera en 2,2 m, el único bajo es el del lavaplatos: tampoco sirve para la estufa.
    const two = kitchen({ sink: 1600 });
    const r2 = runCommand(two.w, two.north, "cocina de 2,2 m con nevera y horno de torre");
    expect(two.w.items.filter((i) => i.elevation === 0 && i.kind === "cabinet" && !i.name.startsWith("Torre")).map((i) => i.name)).toEqual(["Bajo lavaplatos"]);
    expect(r2.message).toContain(SHORT);
    // Con un bajo de 600 o más, la nota de siempre.
    const wide = kitchen({ sink: 1600 });
    expect(planKitchen(wide.w, { ...wide.o, appliances: [FRIDGE, TOWER] }).notes).toContain(NO_GAS);
  });

  it("sin tower, o con tower: false, la cocina es la de siempre; con estufa de piso el horno sobra", () => {
    const { w, o } = kitchen({ sink: 1600, gas: 3200 });
    const plain = planKitchen(w, { ...o, appliances: [FRIDGE, { type: "oven" }] });
    expect(planKitchen(w, { ...o, appliances: [FRIDGE, { type: "oven", tower: false }] })).toEqual(plain);
    expect(plain.modules.some((m) => m.role === "tower")).toBe(false);
    // tower solo cuenta en el horno.
    expect(planKitchen(w, { ...o, appliances: [{ type: "fridge", tower: true }] })).toEqual(planKitchen(w, { ...o, appliances: [FRIDGE] }));
    const range = planKitchen(w, { ...o, appliances: [{ type: "range" }, TOWER] });
    expect(range.skipped).toContainEqual({ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." });
    expect(range.modules.some((m) => m.role === "tower")).toBe(false);
  });

  it("nada a medias: si algo falla al armar, no quedan cajas, horno ni tomas", () => {
    const { w, room, o } = kitchen();
    const before = JSON.stringify(w);
    let value: ElectricPoint[] | undefined = room.points;
    // Falla la primera toma, la del horno, con las cajas y el horno ya puestos.
    Object.defineProperty(room, "points", { configurable: true, enumerable: true, get: () => value, set: (v: ElectricPoint[] | undefined) => { if (v?.some((p) => p.name === "Toma · horno")) throw new Error("fallo forzado"); value = v; } });
    expect(() => buildKitchen(w, { ...o, outlets: true, appliances: [TOWER] })).toThrow("fallo forzado");
    expect(w.items).toEqual([]);
    expect(JSON.stringify(w)).toBe(before);
  });
});

describe("la orden: horno de torre", () => {
  /** El horno que la frase le pide a la cocina, visto en el mundo: en torre, bajo el mesón o ninguno. */
  const oven = (text: string) => {
    const { w, north } = kitchen({ sink: 1600, gas: 3200 });
    const r = runCommand(w, north, text);
    expect(r.ok, `${text}: ${r.message}`).toBe(true);
    return { kind: w.items.some((i) => i.name === "Torre · horno") ? "torre" : w.items.some((i) => i.name === "Bajo horno") ? "bajo" : w.items.some((i) => i.name === "Horno") ? "?" : "ninguno", r, w };
  };
  it("lee la torre en sus formas, y \"sin torre\" la deja fuera", () => {
    for (const text of ["cocina con horno de torre", "cocina con horno en torre", "cocina con torre de horno", "cocina con torre para el horno", "cocina con horno en columna", "cocina con nevera y horno de torre", "cocina con nevera, lavavajillas, horno de torre y tomas", "cocina con torre"]) expect(oven(text).kind, text).toBe("torre");
    for (const text of ["cocina con horno", "cocina con horno bajo", "cocina con horno sin torre"]) expect(oven(text).kind, text).toBe("bajo");
    expect(oven("cocina sin torre").kind).toBe("ninguno");
    // Ya no dice que la torre se pone aparte.
    expect(oven("cocina con horno de torre").r.message).not.toContain("Lo demás se pone aparte");
  });

  it("la frase da lo mismo que pedirle al motor el horno en torre, con lo demás leído igual", () => {
    const twin = (opts: Partial<KitchenOptions>) => { const { w, o } = kitchen({ sink: 1600, gas: 3200 }); return { w, message: describeKitchen(buildKitchen(w, { ...o, ...opts }).plan).join(" ") }; };
    const cases: [string, Partial<KitchenOptions>][] = [
      ["cocina con nevera y horno de torre", { appliances: [FRIDGE, TOWER] }],
      ["cocina con nevera, lavavajillas, horno de torre y tomas", { appliances: [FRIDGE, { type: "dishwasher" }, TOWER], outlets: true }],
      ["cocina de 3,5 m con nevera de 80 cm a la derecha y torre de horno sin altos", { length: 3500, uppers: false, appliances: [{ type: "fridge", width: 800, side: "right" }, TOWER] }],
      ["cocina con nevera de 185 cm de alto y horno en torre sin puente", { bridge: false, appliances: [{ type: "fridge", height: 1850 }, TOWER] }],
      ["cocina a 20 cm de la izquierda con horno de torre", { from: 200, appliances: [TOWER] }],
    ];
    for (const [text, opts] of cases) {
      const { r, w } = oven(text), t = twin(opts);
      expect(r.message, text).toBe(t.message);
      expect(w.items, text).toEqual(t.w.items);
    }
  });

  it("la torre de otra cosa no es la del horno: sale como antes, sin horno y con lo demás aparte", () => {
    const OTHERS = "La cocina solo acomoda nevera, lavavajillas, horno y estufa de piso. Lo demás se pone aparte: clic en el muro y escribe su nombre.";
    const plain = (opts: Partial<KitchenOptions>) => { const { w, o } = kitchen({ sink: 1600, gas: 3200 }); return describeKitchen(buildKitchen(w, { ...o, ...opts }).plan).join(" "); };
    const alone = plain({}), cold = plain({ appliances: [FRIDGE] });
    const cases: [string, string][] = [
      ["cocina con torre de microondas", alone], ["cocina con lavadora y secadora en torre", alone], ["cocina con microondas en torre", alone],
      ["cocina con torre de lavadora", alone], ["cocina con torre lavadora secadora", alone], ["cocina con torre de secadora y lavadora", alone],
      ["cocina con torre de lavado", alone], ["cocina con torre de despensa", alone],
      ["cocina con nevera y torre de lavadora y secadora", cold], ["cocina con nevera y torre despensera", cold], ["cocina con nevera y despensa en torre", cold],
      ["cocina con torre para la nevera", cold], ["cocina con nevera en torre", cold],
    ];
    for (const [text, said] of cases) {
      const { kind, r } = oven(text);
      expect(kind, text).toBe("ninguno");
      expect(r.message, text).toBe(`${said} ${OTHERS}`);
    }
    // Con las dos en la frase, la del horno se pone y la otra va aparte. "sin torre de microondas" no le quita la torre al horno.
    for (const text of ["cocina con horno de torre y torre de microondas", "cocina con horno de torre, sin torre de microondas"]) {
      const { kind, r } = oven(text);
      expect(kind, text).toBe("torre");
      expect(r.message, text).toBe(`${plain({ appliances: [TOWER] })} ${OTHERS}`);
    }
  });
});
