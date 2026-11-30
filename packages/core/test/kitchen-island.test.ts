import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  addBlock, addFixture, addOpening, addRoom, assemblyHtml, buildAssemblyPlan, buildCutlist, buildKitchen, checkWorld, createWorld, describeKitchen, describeWorld, distanceToWall, exportGltf,
  ISLAND, itemBox, itemModel, itemTransform, localToWorld, mergedModel, panelBox, placeCabinet, planKitchen, quoteWorld, runCommand, spanOnWall, StaticCatalogProvider, validateFurniture,
  type KitchenOptions, type PlacedItem, type Selection, type StaticCatalog, type WallSide, type World,
} from "../src/index.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog-ejemplo.json", import.meta.url), "utf8")) as StaticCatalog;

/** Cuarto "Cocina" de 4000 x 4000 x 2400 por defecto. `o` arma las opciones de la cocina sobre el muro norte; `points` pone el lavaplatos a 1,2 m y el gas a 2,9 m. */
function kitchen(opts: { width?: number; depth?: number; points?: boolean } = {}) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width: opts.width ?? 4000, depth: opts.depth ?? 4000, height: 2400 });
  const wall = (side: WallSide) => ({ kind: "wall", roomId: room.id, wall: side }) as Selection;
  if (opts.points !== false) {
    runCommand(w, wall("north"), "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, wall("north"), "punto de gas a 2,9 m de la izquierda");
  }
  const o = (extra: Partial<KitchenOptions> = {}): KitchenOptions => ({ roomId: room.id, wall: "north", island: true, ...extra });
  return { w, room, wall, o };
}
const isle = (w: World) => w.items.filter((i) => i.name.startsWith("Isla"));
/** La isla de izquierda a derecha, mirando el muro norte: nombre, y de dónde a dónde va a lo largo de él. */
const islandRow = (w: World) => isle(w).map((i) => { const [a, b] = spanOnWall(w.rooms[0], "north", itemBox(w.rooms[0], i)); return [i.name, a, b - a] as const; }).sort((x, y) => x[1] - y[1]);
/** La caja del mesón de un mueble en el mundo, si lo lleva. */
function counterBox(w: World, item: PlacedItem) {
  const room = w.rooms.find((r) => r.id === item.roomId)!, panel = itemModel(item).panels.find((p) => p.id === "countertop");
  return panel ? localToWorld(panelBox(panel)!, itemTransform(room, item)) : undefined;
}
/** Avisos que la isla trajo: los de su mundo que no están en el mismo mundo con la misma cocina sin isla. */
function bornWith(w: World, opts: KitchenOptions) {
  const twin: World = JSON.parse(JSON.stringify(w));
  buildKitchen(twin, { ...opts, island: undefined });
  const known = checkWorld(twin).map((i) => i.message);
  buildKitchen(w, opts);
  return checkWorld(w).filter((i) => { const k = known.indexOf(i.message); if (k >= 0) known.splice(k, 1); return k < 0; });
}

describe("cocina con isla: dónde va y cómo es", () => {
  it("escenario de referencia: 4 x 4 m, nevera a la izquierda; la isla de 2190 frente a los bajos, con 1000 de pasillo y 1724 de paso hasta el muro sur", () => {
    const { w, room, wall } = kitchen();
    const r = runCommand(w, wall("north"), "cocina con nevera e isla");
    expect(r.ok, r.message).toBe(true);
    // La fila, la de siempre: nevera de 25 a 725, remate de 125 y bajos de 875 a 4000.
    expect(w.items.filter((i) => i.wall === "north" && i.elevation === 0).map((i) => [i.name, i.offset, i.params.width])).toEqual([
      ["Bajo lavaplatos", 875, 800], ["Bajo 1", 1675, 462], ["Cajonera de cocina", 2137, 463], ["Bajo estufa", 2600, 600], ["Bajo 2", 3200, 800], ["Nevera", 25, 700],
    ]);
    // El tramo de bajos sin nevera mide 3125: el tope de 2400 le gana. Centrada en él (de 1238 a 3638) le quedarían 362 al muro este, y una punta pide 900:
    // con 900 a cada muro caben 2200, que en tres módulos iguales y redondos son 3 x 730 = 2190. Se corre a la izquierda lo justo: de 910 a 3100, 900 hasta el muro este.
    expect(islandRow(w)).toEqual([["Isla 1", 910, 730], ["Isla 2", 1640, 730], ["Isla · cajonera", 2370, 730]]);
    // Mira hacia la fila: se apoya, de espaldas, en el muro sur. Su espalda a 1724 de él: 4000 - (638 del mesón de la fila + 1000 de pasillo + 638 de la isla con su mesón).
    for (const i of isle(w)) expect([i.wall, i.gap, i.elevation]).toEqual(["south", 1724, 0]);
    expect(isle(w).map((i) => i.offset)).toEqual([2360, 1630, 900]);
    // La cajonera, frente a la estufa (2600 a 3200): cajones para las ollas. El mesón lo lleva ella, de punta a punta.
    const drawers = isle(w).find((i) => i.name === "Isla · cajonera")!;
    expect(drawers.params).toMatchObject({ width: 730, height: 900, depth: 600, drawers: 3, drawerHeight: 240, plinthHeight: 100, joinery: "minifix", countertop: { span: 2190 } });
    for (const i of isle(w).filter((x) => x !== drawers)) expect(i.params).toMatchObject({ doors: 2, shelves: 1, underCountertop: true });
    // En el mundo: el mesón de la fila llega a 638 del muro norte; el de la isla va de 1638 a 2276 y de 910 a 3100. Entre los dos, el pasillo de 1000.
    const top = counterBox(w, drawers)!, rowTop = counterBox(w, w.items.find((i) => i.name === "Bajo lavaplatos")!)!;
    expect([top.min[0], top.max[0], top.min[2], top.max[2]]).toEqual([910, 3100, 1638, 2276]);
    expect(rowTop.max[2]).toBe(638);
    // Las puertas de la isla quedan a 1658 del muro norte, mirando a él; su espalda, a 1724 del muro sur.
    expect(distanceToWall(room, "north", itemBox(room, drawers))).toBe(1658);
    expect(distanceToWall(room, "south", itemBox(room, drawers))).toBe(1724);
    const twin = kitchen();
    const plan = planKitchen(twin.w, twin.o({ appliances: [{ type: "fridge" }] }));
    expect(plan.island).toMatchObject({ wall: "south", gap: 1724, from: 910, width: 2190, aisle: 1000, passage: 1724 });
    expect(plan.island!.modules.map((m) => [m.name, m.role, m.offset, m.params.width])).toEqual([["Isla 1", "island", 2360, 730], ["Isla 2", "island", 1630, 730], ["Isla · cajonera", "island", 900, 730]]);
    // La isla no es de la fila: ni en sus módulos ni en su frase.
    expect(plan.modules.some((m) => m.role === "island")).toBe(false);
    // Se dice al final, corta: ancho, dónde, sus muebles, el pasillo y el paso, y la nota de la espalda.
    expect(r.message.endsWith([
      "Isla de 2190 mm frente al muro norte, de 910 a 3100 mm, mirando a la cocina: Isla 1 730 · Isla 2 730 · Isla · cajonera 730.",
      "Pasillo de 1000 mm entre los mesones y paso de 1724 mm detrás.",
      "Isla: su espalda queda a la vista y la cierra el fondo de cada mueble. Si la quieres más bonita, enchápala o píntala.",
    ].join(" "))).toBe(true);
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo(s) con mesón corrido, 1 electrodoméstico(s) y 5 alto(s).")).toBe(true);
    // Nada se monta en nada, nadie tapa una puerta, y las puertas y cajones de la isla y de la fila no chocan entre sí.
    expect(checkWorld(w).filter((i) => /^(items-overlap|blocks-door|hits-block|door-clearance|tight-passage|front-clearance)$/.test(i.code))).toEqual([]);
    expect(checkWorld(w).filter((i) => i.code === "motion-collision" && /Isla/.test(i.message))).toEqual([]);
    // describeWorld dice que va suelta y hacia dónde mira.
    expect(describeWorld(w)).toContain("- Isla · cajonera (id: isla-cajonera): 730 x 900 x 600, en muro sur de 900 a 1630, suelto, separado 1724 del muro, mirando al norte; 0 puerta(s), 0 repisa(s), 3 cajón(es), unión minifix");
  });

  it("la isla no cambia la cocina: la misma fila, el mismo texto, y la isla al final", () => {
    for (const extra of [{}, { appliances: [{ type: "fridge" as const }, { type: "dishwasher" as const }] }, { uppers: false }, { corner: {} }, { outlets: true, appliances: [{ type: "oven" as const, tower: true }] }]) {
      const a = kitchen({ width: 5000, depth: 4500 }), b = kitchen({ width: 5000, depth: 4500 });
      const with_ = buildKitchen(a.w, a.o(extra)), without = buildKitchen(b.w, b.o({ ...extra, island: undefined }));
      const { island, ...rest } = with_.plan;
      expect(rest, JSON.stringify(extra)).toEqual(without.plan);
      expect(island).toBeDefined();
      const said = describeKitchen(with_.plan), before = describeKitchen(without.plan);
      expect(said.slice(0, before.length)).toEqual(before);
      expect(said[before.length]).toMatch(/^Isla de \d+ mm frente al muro norte/);
      expect(a.w.items.slice(0, b.w.items.length)).toEqual(b.w.items);
      // Los muebles de la isla van al final.
      expect(with_.items.slice(-island!.modules.length).every((i) => i.name.startsWith("Isla"))).toBe(true);
    }
  });

  it("cuarto justo: el pasillo baja hasta 900 y lo dice; con 100 más vuelve a 1000", () => {
    // 638 + 900 + 638 + 900 = 3076.
    const tight = kitchen({ depth: 3076 });
    const r = runCommand(tight.w, tight.wall("north"), "cocina con nevera e isla");
    expect(r.message).toContain("Pasillo de 900 mm entre los mesones y paso de 900 mm detrás. Isla: el pasillo quedó de 900 mm. Para 1000 no queda espacio detrás.");
    expect(isle(tight.w).map((i) => i.gap)).toEqual([900, 900, 900]);
    // Con 3100, el pasillo de 924 se redondea a 920 y el paso queda de 904.
    const mid = kitchen({ depth: 3100 });
    expect(planKitchen(mid.w, mid.o({ appliances: [{ type: "fridge" }] })).island).toMatchObject({ aisle: 920, passage: 904, gap: 904 });
    const ok = kitchen({ depth: 3176 });
    const plan = planKitchen(ok.w, ok.o({ appliances: [{ type: "fridge" }] }));
    expect(plan.island).toMatchObject({ aisle: 1000, passage: 900 });
    expect(plan.island!.notes).toEqual(["Isla: su espalda queda a la vista y la cierra el fondo de cada mueble. Si la quieres más bonita, enchápala o píntala."]);
  });

  it("cuarto chico: no cabe, dice cuánto pide y cuánto hay, y la cocina sale igual", () => {
    const { w, wall } = kitchen({ depth: 3000 });
    const twin = kitchen({ depth: 3000 });
    runCommand(twin.w, twin.wall("north"), "cocina con nevera");
    const r = runCommand(w, wall("north"), "cocina con nevera e isla");
    expect(r.ok).toBe(true);
    expect(w.items).toEqual(twin.w.items);
    expect(r.message.endsWith("Isla: sin colocar. Desde el muro norte, la cocina, un pasillo de 900, la isla y un paso de 900 detrás piden 3076 mm. El cuarto mide 3000.")).toBe(true);
    const fresh = kitchen({ depth: 3000 });
    const plan = planKitchen(fresh.w, fresh.o());
    expect(plan.island).toBeUndefined();
    expect(plan.skipped).toEqual([{ type: "island", reason: "Isla: sin colocar. Desde el muro norte, la cocina, un pasillo de 900, la isla y un paso de 900 detrás piden 3076 mm. El cuarto mide 3000." }]);
    // Angosto: 2500 de muro no dejan 900 de isla con 900 a cada lado.
    const narrow = kitchen({ width: 2500 });
    expect(planKitchen(narrow.w, narrow.o()).skipped.at(-1)!.reason).toBe("Isla: sin colocar. Pide 900 mm de ancho, con 900 de paso en cada punta, y frente a la cocina caben 700.");
  });

  it("ancho pedido: tal cual, centrado frente a los bajos; si no cabe, más angosta y lo dice; más de 2,44 m, el mesón con unión", () => {
    const big = kitchen({ width: 5000, depth: 4500 });
    runCommand(big.w, big.wall("north"), "cocina con isla de 1,8 m");
    // La fila de 4000 no lleva nevera: sus bajos van de 0 a 4000 y la isla de 1800 queda centrada en ellos.
    expect(islandRow(big.w)).toEqual([["Isla 1", 1100, 600], ["Isla 2", 1700, 600], ["Isla · cajonera", 2300, 600]]);
    // Pedida de 2,4 m en el cuarto de referencia: con 900 a cada muro, quedó de 2190.
    const ref = kitchen();
    expect(runCommand(ref.w, ref.wall("north"), "cocina con nevera e isla de 2,4 m").message).toContain("Isla: pediste 2400 mm de ancho. Con 900 de paso en cada punta, quedó de 2190.");
    // Si lo que la angosta es la fila y no el paso en las puntas, la nota lo dice así. Fila de 1200 desde 2000 en un cuarto de 5 x 5: a cada punta le quedan 2000 y 1800.
    const short = kitchen({ width: 5000, depth: 5000 });
    const said = runCommand(short.w, short.wall("north"), "cocina de 1,2 m a 2 m de la izquierda con isla de 1,5 m").message;
    expect(islandRow(short.w).map(([, a, width]) => [a, width])).toEqual([[2000, 600], [2600, 600]]);
    expect(said).toContain("Isla: pediste 1500 mm de ancho. No se sale del frente de la cocina, que mide 1200: quedó de 1200.");
    expect(said).not.toContain("de paso en cada punta, quedó");
    // En la L de 3 m desde 2000, la fila la corta por un lado y el paso de 900 al brazo de giro por el otro.
    const ell = kitchen({ width: 5000, depth: 5000 });
    expect(runCommand(ell.w, ell.wall("north"), "cocina en L de 3 m y 2,5 m con isla de 1,5 m").message).toContain("Isla: pediste 1500 mm de ancho. No se sale del frente de la cocina, de 2000 a 5000 mm, y deja 900 de paso en cada punta: quedó de 1460.");
    // Un ancho que no reparte en módulos iguales: el último se queda con lo que sobre, como en la fila.
    const odd = kitchen({ width: 5000, depth: 4500 });
    expect(planKitchen(odd.w, odd.o({ island: { width: 1850 } })).island!.modules.map((m) => m.params.width)).toEqual([616, 616, 618]);
    // 2600: cuatro muebles de 650 y el mesón no sale de un tablero.
    const long = kitchen({ width: 6000, depth: 4500 });
    const r = runCommand(long.w, long.wall("north"), "cocina de 4 m con isla de 2,6 m");
    expect(islandRow(long.w).map(([, , width]) => width)).toEqual([650, 650, 650, 650]);
    expect(r.message).toContain("Isla: su mesón mide 2600 mm y no sale de un tablero de 2,44 m: se hace en dos tramos con unión, o se compra postformado o en piedra por metro.");
    // Fuera de rango: error, y no queda nada.
    const bad = kitchen();
    expect(() => planKitchen(bad.w, bad.o({ island: { width: 800 } }))).toThrow("Isla: el ancho va de 900 a 3000 mm; pediste 800.");
    expect(() => planKitchen(bad.w, bad.o({ island: { width: 3200 } }))).toThrow("Isla: el ancho va de 900 a 3000 mm; pediste 3200.");
    expect(bad.w.items).toEqual([]);
  });

  it("pasillo pedido: de 900 a 1500; si no cabe, lo que quepa y lo dice; fuera de rango, error", () => {
    const big = kitchen({ width: 5000, depth: 4500 });
    expect(planKitchen(big.w, big.o({ island: { aisle: 1100 } })).island).toMatchObject({ aisle: 1100, passage: 2124 });
    const ok = kitchen({ depth: 3176 });
    const plan = planKitchen(ok.w, ok.o({ appliances: [{ type: "fridge" }], island: { aisle: 1100 } }));
    expect(plan.island).toMatchObject({ aisle: 1000, passage: 900 });
    expect(plan.island!.notes[0]).toBe("Isla: pediste un pasillo de 1100 mm y caben 1000.");
    const bad = kitchen();
    expect(() => buildKitchen(bad.w, bad.o({ island: { aisle: 800 } }))).toThrow("Isla: el pasillo va de 900 a 1500 mm; pediste 800.");
    expect(() => buildKitchen(bad.w, bad.o({ island: { aisle: 1600 } }))).toThrow("Isla: el pasillo va de 900 a 1500 mm; pediste 1600.");
    expect(bad.w.items).toEqual([]);
    expect(runCommand(bad.w, bad.wall("north"), "cocina con isla y pasillo de 80 cm")).toMatchObject({ ok: false, message: "Isla: el pasillo va de 900 a 1500 mm; pediste 800." });
    expect(bad.w.items).toEqual([]);
  });
});

describe("cocina con isla: lo que hay en el cuarto", () => {
  it("una puerta en el muro de enfrente la libra sola; una ancha al lado la angosta; si no deja sitio, no se pone y dice cuál estorba", () => {
    // Puerta de 900 centrada en el muro sur: frente a ella quedan libres 900, y el paso de la isla es de 1724.
    const front = kitchen();
    runCommand(front.w, front.wall("south"), "puerta de 90 x 205 centrada");
    const opts = front.o({ appliances: [{ type: "fridge" }] });
    expect(bornWith(front.w, opts)).toEqual([]);
    expect(islandRow(front.w).map(([, a]) => a)).toEqual([910, 1640, 2370]);
    // Una de 1200 en el muro este, de 1600 a 2800 de norte a sur: su hoja barre 1200. La isla termina a 1200 de ese muro y queda de 1890.
    const side = kitchen();
    runCommand(side.w, side.wall("east"), "puerta de 120 x 205 a 1,6 m de la izquierda");
    expect(bornWith(side.w, side.o({ appliances: [{ type: "fridge" }] }))).toEqual([]);
    expect(islandRow(side.w)).toEqual([["Isla 1", 910, 630], ["Isla 2", 1540, 630], ["Isla · cajonera", 2170, 630]]);
    // Dos puertas de 1200, una a cada lado, en un cuarto de 3200 de fondo: entre las dos quedan 1600.
    const both = kitchen({ depth: 3200 });
    runCommand(both.w, both.wall("east"), "puerta de 120 x 205 a 1,6 m de la izquierda");
    runCommand(both.w, both.wall("west"), "puerta de 120 x 205 a 50 cm de la izquierda");
    expect(bornWith(both.w, both.o({ appliances: [{ type: "fridge" }] }))).toEqual([]);
    expect(islandRow(both.w)).toEqual([["Isla 1", 1200, 800], ["Isla · cajonera", 2000, 800]]);
    // En un cuarto de 2800 de ancho, una puerta de 1200 al lado no deja los 900: con 900 al muro oeste y 1200 al este, caben 700.
    const none = kitchen({ width: 2800 });
    runCommand(none.w, none.wall("east"), "puerta de 120 x 205 a 1,6 m de la izquierda");
    const plan = planKitchen(none.w, none.o());
    expect(plan.island).toBeUndefined();
    expect(plan.skipped.at(-1)!.reason).toBe("Isla: sin colocar. Frente a la cocina estorba la puerta del muro este. Pide 900 mm de ancho con 900 de paso alrededor, y caben 700.");
  });

  it("columna en medio: la isla se corre para librarla con su paso; si no queda sitio, no se pone y lo dice", () => {
    // Columna de 300 x 300 a 4,3 m del oeste en un cuarto de 6 x 4,5, con la cocina de 6 m: centrada, la isla de 2400 iría de 1800 a 4200.
    // Se corre a la izquierda hasta quedar a 900 de la columna: de 1000 a 3400.
    const ok = kitchen({ width: 6000, depth: 4500 });
    addBlock(ok.w, ok.room.id, { name: "Columna", x: 4300, z: 1800, width: 300, depth: 300 });
    expect(bornWith(ok.w, ok.o({ length: 6000 }))).toEqual([]);
    const row = islandRow(ok.w);
    expect([row[0][1], row.at(-1)![1] + row.at(-1)![2]]).toEqual([1000, 3400]);
    expect(row.map(([, , width]) => width)).toEqual([800, 800, 800]);
    // En el cuarto de referencia, una columna a 2,6 m del oeste y 1,8 m del norte cae en la franja de la isla: a su izquierda caben 800, no 900.
    const { w, wall } = kitchen();
    runCommand(w, { kind: "room", roomId: w.rooms[0].id }, "columna de 30 x 30 a 2,6 m del muro oeste y 1,8 m del muro norte");
    const r = runCommand(w, wall("north"), "cocina con nevera e isla");
    expect(r.ok).toBe(true);
    expect(r.message.endsWith("Isla: sin colocar. Frente a la cocina estorba Columna. Pide 900 mm de ancho con 900 de paso alrededor, y caben 800.")).toBe(true);
    expect(isle(w)).toEqual([]);
  });

  it("un mueble ya puesto en el centro estorba: no se pone y lo dice; uno contra el muro de enfrente acorta el paso", () => {
    const { w, wall } = kitchen();
    runCommand(w, { kind: "room", roomId: w.rooms[0].id }, "mesa de tubo de 120 x 75 x 60");
    const r = runCommand(w, wall("north"), "cocina con nevera e isla");
    expect(r.message.endsWith("Isla: sin colocar. Frente a la cocina estorba Mesa de tubo. Pide 900 mm de ancho con 900 de paso alrededor, y no cabe.")).toBe(true);
    expect(w.items.map((i) => i.name)).not.toContain("Isla 1");
    // Un bajo de 600 contra el muro sur, detrás de la isla: el paso se mide hasta su frente.
    const back = kitchen();
    placeCabinet(back.w, { roomId: back.room.id, wall: "south", offset: 1500, name: "Aparador", params: { width: 1000, height: 900, depth: 600, doors: 2 } });
    expect(bornWith(back.w, back.o({ appliances: [{ type: "fridge" }] }))).toEqual([]);
    expect(isle(back.w)).toHaveLength(3);
    const fresh = kitchen();
    placeCabinet(fresh.w, { roomId: fresh.room.id, wall: "south", offset: 1500, name: "Aparador", params: { width: 1000, height: 900, depth: 600, doors: 2 } });
    // 4000 - 618 del aparador - 638 - 638 = 2106: el pasillo de 1000 deja un paso de 1106 hasta el frente del aparador.
    expect(planKitchen(fresh.w, fresh.o({ appliances: [{ type: "fridge" }] })).island).toMatchObject({ aisle: 1000, passage: 1106 });
  });

  it("cocina en L: la isla va frente al brazo del muro principal y deja 900 hasta el frente del brazo de giro", () => {
    const { w, room, wall } = kitchen({ width: 5000, depth: 4500 });
    const r = runCommand(w, wall("north"), "cocina en L con nevera e isla");
    expect(r.ok, r.message).toBe(true);
    expect(r.message.startsWith("Cocina en L de 4000 y 4000 mm, con la esquina entre el muro norte y el muro este.")).toBe(true);
    // El mesón del brazo este llega a 638 de su muro: la isla termina 900 antes, en 5000 - 638 - 900 = 3462.
    expect(islandRow(w)).toEqual([["Isla 1", 1062, 800], ["Isla 2", 1862, 800], ["Isla · cajonera", 2662, 800]]);
    const east = w.items.filter((i) => i.wall === "east" && i.elevation === 0).map((i) => counterBox(w, i)).filter((b) => b);
    expect(Math.min(...east.map((b) => b!.min[0]))).toBe(5000 - 638);
    expect(r.message).toContain("Isla de 2400 mm frente al muro norte, de 1062 a 3462 mm, mirando a la cocina: Isla 1 800 · Isla 2 800 · Isla · cajonera 800. Pasillo de 1000 mm entre los mesones y paso de 2224 mm detrás.");
    expect(checkWorld(w).filter((i) => /^(items-overlap|blocks-door|hits-block|door-clearance|tight-passage|front-clearance)$/.test(i.code))).toEqual([]);
    expect(checkWorld(w).filter((i) => i.code === "motion-collision" && /Isla/.test(i.message))).toEqual([]);
    void room;
  });

  it("desde los cuatro muros: la isla queda frente a la fila, a la misma distancia, mirándola", () => {
    for (const side of ["north", "east", "south", "west"] as const) {
      const { w, room, wall } = kitchen({ width: 4500, depth: 4500, points: false });
      const r = runCommand(w, wall(side), "cocina con isla");
      expect(r.ok, `${side}: ${r.message}`).toBe(true);
      const opposite = { north: "south", south: "north", east: "west", west: "east" }[side];
      for (const i of isle(w)) {
        expect(i.wall, side).toBe(opposite);
        // Su frente a 1658 del muro de la cocina (638 + 1000 + 20 de vuelo), su espalda a 2224 del de enfrente.
        expect(distanceToWall(room, side, itemBox(room, i)), side).toBe(1658);
        expect(distanceToWall(room, opposite as WallSide, itemBox(room, i)), side).toBe(2224);
      }
      const spans = isle(w).map((i) => spanOnWall(room, side, itemBox(room, i)));
      expect([Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))], side).toEqual([900, 3300]);
      expect(r.message, side).toContain("Isla de 2400 mm frente al ");
    }
  });

  it("sin altos: la misma isla", () => {
    const a = kitchen(), b = kitchen();
    runCommand(a.w, a.wall("north"), "cocina con nevera e isla, sin altos");
    runCommand(b.w, b.wall("north"), "cocina con nevera e isla");
    expect(a.w.items.some((i) => i.elevation >= 1500)).toBe(false);
    expect(isle(a.w)).toEqual(isle(b.w));
  });
});

describe("cocina con isla: las reglas, una por una", () => {
  it("el tramo de bajos no cuenta la torre, y sí cuenta una estufa de piso en la punta", () => {
    // Bajos de 875 a 3200; la torre va de 3400 a 4000. Sin ella el tramo mide 2325: tres módulos de 770, centrados en 2037 y corridos a 900 del muro oeste.
    const tower = kitchen({ width: 5000, depth: 5000 });
    runCommand(tower.w, tower.wall("north"), "cocina con nevera y horno de torre e isla");
    expect(islandRow(tower.w)).toEqual([["Isla 1", 900, 770], ["Isla 2", 1670, 770], ["Isla · cajonera", 2440, 770]]);
    // Fila de 2 m desde 2000 con la estufa de piso en la punta derecha (3400 a 4000): el tramo llega a 4000 y la isla mide 1980, con la cajonera frente a la estufa.
    const range = kitchen({ width: 5000, depth: 4500, points: false });
    runCommand(range.w, range.wall("north"), "punto de gas a 3,7 m de la izquierda");
    runCommand(range.w, range.wall("north"), "cocina de 2 m a 2 m de la izquierda con estufa de piso e isla");
    expect(range.w.items.find((i) => i.name === "Estufa de piso")!.offset).toBe(3400);
    expect(islandRow(range.w)).toEqual([["Isla 1", 2010, 660], ["Isla 2", 2670, 660], ["Isla · cajonera", 3330, 660]]);
  });

  it("frente a la nevera, el pasillo se mide desde su frente, no desde el mesón", () => {
    // La nevera, a la derecha, sale 700 del muro; la isla de 3 m pasa frente a ella. Su mesón queda a 700 + 1000 = 1700 del muro norte.
    const { w, room, wall } = kitchen({ width: 5000, depth: 4500, points: false });
    runCommand(w, wall("north"), "cocina con nevera a la derecha e isla de 3 m");
    expect(w.items.find((i) => i.name === "Nevera")!.offset).toBe(3275);
    expect(islandRow(w).map(([, a, width]) => [a, width])).toEqual([[900, 750], [1650, 750], [2400, 750], [3150, 750]]);
    const top = counterBox(w, isle(w).find((i) => i.params.countertop)!)!;
    expect(top.min[2]).toBe(1700);
    for (const i of isle(w)) expect([distanceToWall(room, "north", itemBox(room, i)), i.gap]).toEqual([1720, 2162]);
  });

  it("una isla de 90 cm: dos muebles de 450, el de puertas con una sola", () => {
    const { w, wall } = kitchen();
    runCommand(w, wall("north"), "cocina con isla de 90 cm");
    expect(isle(w).map((i) => [i.name, i.params.width, i.params.doors ?? 0, i.params.drawers ?? 0])).toEqual([["Isla 1", 450, 1, 0], ["Isla · cajonera", 450, 0, 3]]);
  });

  it("el paso en las puntas cubre los 600 del pasillo junto a la isla: una columna ahí la corre", () => {
    // Columna de 150 a 3300 del oeste y 1238 del norte: en el pasillo, a 400 del frente del mesón de la isla y a 200 de su punta. La isla se angosta a 1500, de 900 a 2400.
    const { w, o } = kitchen();
    addBlock(w, w.rooms[0].id, { name: "Columna", x: 3300, z: 1238, width: 150, depth: 150 });
    const opts = o({ appliances: [{ type: "fridge" }] });
    expect(planKitchen(w, opts).island).toMatchObject({ from: 900, width: 1500 });
    expect(bornWith(w, opts)).toEqual([]);
  });

  it("donde barren las puertas de otro mueble no va la isla, contando lo que la hoja pasa de su costado", () => {
    // Un aparador de una puerta de 1200 contra el muro sur, de 0 a 1200 medido en el norte: su hoja llega a 2182 del muro norte y la isla va hasta 2276.
    // Lo que barre, más 0,35 de la hoja a cada lado (420), llega a 1620: la isla arranca ahí y queda de 1480.
    const { w, room, o } = kitchen();
    placeCabinet(w, { roomId: room.id, wall: "south", offset: 2800, name: "Aparador", params: { width: 1200, height: 900, depth: 600, doors: 1 } });
    const opts = o({ appliances: [{ type: "fridge" }] });
    expect(planKitchen(w, opts).island).toMatchObject({ from: 1620, width: 1480 });
    expect(bornWith(w, opts)).toEqual([]);
  });

  it("con algo detrás, el pasillo tampoco baja de 900", () => {
    // Aparadores en todo el muro sur de un cuarto de 3600: hasta su frente quedan 2982, y un paso de 900 deja solo 800 de pasillo. No se pone.
    const tight = kitchen({ depth: 3600 });
    for (const offset of [0, 1000, 2000, 3000]) placeCabinet(tight.w, { roomId: tight.room.id, wall: "south", offset, name: "Aparador", params: { width: 1000, height: 900, depth: 600, doors: 2 } });
    const plan = planKitchen(tight.w, tight.o({ appliances: [{ type: "fridge" }] }));
    expect(plan.island).toBeUndefined();
    expect(plan.skipped.at(-1)!.reason).toBe("Isla: sin colocar. Frente a la cocina estorba Aparador. Pide 900 mm de ancho con 900 de paso alrededor, y no cabe.");
    // Con 100 más, cabe con 900 de pasillo y 906 de paso hasta los aparadores.
    const ok = kitchen({ depth: 3700 });
    for (const offset of [0, 1000, 2000, 3000]) placeCabinet(ok.w, { roomId: ok.room.id, wall: "south", offset, name: "Aparador", params: { width: 1000, height: 900, depth: 600, doors: 2 } });
    expect(planKitchen(ok.w, ok.o({ appliances: [{ type: "fridge" }] })).island).toMatchObject({ aisle: 900, passage: 906 });
  });
});

describe("cocina con isla: nada a medias, y entra al despiece y al precio", () => {
  it("el plan no toca el mundo; si la isla no se puede colocar, no queda ni la cocina", () => {
    const { w, o } = kitchen();
    const opts = o({ appliances: [{ type: "fridge" }], outlets: true });
    const before = JSON.stringify(w);
    expect(planKitchen(w, opts).island).toBeDefined();
    expect(JSON.stringify(w)).toBe(before);
    // El primer mueble de la isla no entra: ni la fila, ni sus aparatos, ni las tomas quedan.
    const twin: World = JSON.parse(before);
    const kitchenOnly = buildKitchen(twin, { ...opts, island: undefined }).items.length;
    class Full<T> extends Array<T> { push(...xs: T[]): number { if (this.length >= kitchenOnly) throw new Error("No entra."); return super.push(...xs); } }
    w.items = new Full<PlacedItem>();
    expect(() => buildKitchen(w, opts)).toThrow("No entra.");
    expect(JSON.stringify({ ...w, items: [...w.items] })).toBe(before);
    // Cuando sale, la isla va al final de lo colocado.
    w.items = [];
    const { items } = buildKitchen(w, opts);
    expect(items.slice(-3).map((i) => i.name)).toEqual(["Isla 1", "Isla 2", "Isla · cajonera"]);
  });

  it("un pedido de isla nunca hace fallar la cocina: el error, si lo hay, es el de la cocina", () => {
    const { w, room, o } = kitchen({ width: 4000, depth: 3000, points: false });
    addOpening(w, room.id, { wall: "north", type: "door", offset: 0, width: 3800, height: 2050 });
    expect(() => planKitchen(w, o({ island: undefined }))).toThrow(/no hay un tramo libre/);
    expect(() => planKitchen(w, o())).toThrow(/no hay un tramo libre/);
  });

  it("despiece, precio, manual y 3D: como cualquier mueble; el precio sube", async () => {
    const a = kitchen(), b = kitchen();
    buildKitchen(a.w, a.o({ appliances: [{ type: "fridge" }] }));
    buildKitchen(b.w, b.o({ appliances: [{ type: "fridge" }], island: undefined }));
    const drawers = isle(a.w).find((i) => i.name === "Isla · cajonera")!, model = itemModel(drawers);
    expect(validateFurniture(model)).toEqual([]);
    for (const i of isle(a.w)) expect(validateFurniture(itemModel(i)), i.name).toEqual([]);
    // El mesón, en el despiece: 2190 x 638.
    const rows = buildCutlist(model).rows;
    expect(rows.find((r) => /Mesón corrido/.test(r.name))).toMatchObject({ qty: 1, height: 2190, width: 638 });
    expect(model.panels.filter((p) => /drawer-front/.test(p.id)).reduce((n, p) => n + p.qty, 0)).toBe(3);
    const providers = [new StaticCatalogProvider(catalog)];
    const own = await quoteWorld(a.w, providers, isle(a.w).map((i) => i.id));
    expect(own.subtotal).toBeGreaterThan(0);
    expect((await quoteWorld(a.w, providers)).subtotal).toBeGreaterThan((await quoteWorld(b.w, providers)).subtotal);
    for (const level of ["guided", "normal", "expert"] as const) {
      const plan = buildAssemblyPlan(model, level);
      const used = plan.steps.flatMap((s) => s.partIds);
      for (const p of plan.parts) expect(used, `${level} ${p.id}`).toContain(p.id);
    }
    expect(assemblyHtml(model, drawers.name)).toContain("Isla · cajonera");
    const gltf = JSON.parse(exportGltf(a.w)) as { nodes: { name?: string }[] };
    expect(gltf.nodes.some((n) => /Isla · cajonera/.test(n.name ?? ""))).toBe(true);
    expect(mergedModel(a.w).panels.some((p) => p.name === "Isla · cajonera · Mesón corrido")).toBe(true);
  });

  it("tres muebles sueltos en fila no dejan un paso angosto entre los de las puntas", () => {
    // 1700 en tres muebles de 566: entre el primero y el tercero hay 566, pero ahí está el de en medio.
    const { w, o } = kitchen({ width: 5000, depth: 4500 });
    buildKitchen(w, o({ island: { width: 1700 } }));
    expect(isle(w).map((i) => i.params.width)).toEqual([566, 566, 568]);
    expect(checkWorld(w).filter((i) => i.code === "tight-passage")).toEqual([]);
    // Dos mesas sueltas a 400 una de otra, sin nada en medio, sí lo dicen.
    const t = kitchen({ points: false });
    for (const offset of [600, 2200]) placeCabinet(t.w, { roomId: t.room.id, wall: "north", offset, gap: 1500, params: { width: 1200, height: 750, depth: 600 }, frame: { type: "table" } });
    expect(checkWorld(t.w).filter((i) => i.code === "tight-passage").map((i) => i.message)).toEqual(["Entre Mesa de tubo y Mesa de tubo queda un paso de 400 mm. Lo mínimo para pasar son 600 mm y lo cómodo 800."]);
  });

  it("las constantes de la isla", () => {
    expect(ISLAND).toMatchObject({ minWidth: 900, maxWidth: 3000, defaultMax: 2400, aisle: 1000, minAisle: 900, maxAisle: 1500, passage: 900 });
  });
});

describe("cocina con isla: las frases", () => {
  /** La frase sobre el muro norte de un cuarto de 5 x 4,5, y lo mismo pedido al motor en un cuarto gemelo: deben dejar el mismo mundo y decir lo mismo. */
  function same(text: string, opts: Partial<KitchenOptions>) {
    const a = kitchen({ width: 5000, depth: 4500 }), b = kitchen({ width: 5000, depth: 4500 });
    const r = runCommand(a.w, a.wall("north"), text);
    expect(r.ok, `${text}: ${r.message}`).toBe(true);
    const { plan } = buildKitchen(b.w, { roomId: b.room.id, wall: "north", ...opts });
    expect(a.w.items, text).toEqual(b.w.items);
    expect(r.message, text).toBe(describeKitchen(plan).join(" "));
    return { r, w: a.w };
  }

  it("\"cocina con isla\", \"con una isla\", \"con isla central\", \"con nevera e isla\", \"en L con isla\": la isla automática", () => {
    for (const text of ["cocina con isla", "cocina con una isla", "cocina con isla central", "Cocina con Isla", "pon una cocina con isla"]) expect(same(text, { island: true }).w.items.some((i) => i.name === "Isla 1"), text).toBe(true);
    same("cocina con nevera e isla", { appliances: [{ type: "fridge" }], island: true });
    same("cocina con isla y nevera", { appliances: [{ type: "fridge" }], island: true });
    same("cocina con nevera, isla y lavavajillas", { appliances: [{ type: "fridge" }, { type: "dishwasher" }], island: true });
    same("cocina en L con isla", { corner: {}, island: true });
    same("cocina en L hacia la izquierda con nevera e isla", { corner: { side: "left" }, appliances: [{ type: "fridge" }], island: true });
  });

  it("el ancho: \"isla de 1,8 m\", \"isla de 180 cm\"; no es el largo de la cocina", () => {
    same("cocina con isla de 1,8 m", { island: { width: 1800 } });
    same("cocina con isla de 180 cm", { island: { width: 1800 } });
    same("cocina con una isla de 2 m", { island: { width: 2000 } });
    // El largo de la cocina sigue siendo el suyo.
    same("cocina de 3 m con isla de 1,5 m", { length: 3000, island: { width: 1500 } });
    same("cocina con isla de 1,5 m y nevera a la derecha", { appliances: [{ type: "fridge", side: "right" }], island: { width: 1500 } });
  });

  it("el pasillo: \"y pasillo de 1,1 m\", \", pasillo de 110 cm\"; no es largo ni arranque", () => {
    same("cocina con isla y pasillo de 1,1 m", { island: { aisle: 1100 } });
    same("cocina con isla, pasillo de 110 cm", { island: { aisle: 1100 } });
    same("cocina con isla de 1,8 m y pasillo de 1,2 m", { island: { width: 1800, aisle: 1200 } });
    same("cocina de 3 m con isla y pasillo de 1,1 m", { length: 3000, island: { aisle: 1100 } });
  });

  it("el pasillo dicho en otro sitio de la orden, o con \"con\" y \"y con\"; y \"isla al centro\"", () => {
    same("cocina con isla con pasillo de 1,2 m", { island: { aisle: 1200 } });
    same("cocina con isla y con pasillo de 120 cm", { island: { aisle: 1200 } });
    same("cocina con nevera, pasillo de 1,2 m e isla", { appliances: [{ type: "fridge" }], island: { aisle: 1200 } });
    same("cocina con isla y nevera, pasillo de 1,2 m", { appliances: [{ type: "fridge" }], island: { aisle: 1200 } });
    same("cocina con isla de 2 m, nevera de 90 cm y pasillo de 1,2 m", { appliances: [{ type: "fridge", width: 900 }], island: { width: 2000, aisle: 1200 } });
    same("cocina con isla al centro", { island: true });
    same("cocina con isla en medio y nevera", { appliances: [{ type: "fridge" }], island: true });
  });

  it("las medidas de un aparato no vuelven la isla un mueble suelto", () => {
    // La misma cocina que sin la isla, con su nevera de esas medidas, y la isla al final.
    for (const [text, alone] of [["cocina con nevera de 70 x 180 x 70 e isla", "cocina con nevera de 70 x 180 x 70"], ["cocina con isla y nevera de 80 x 185", "cocina con nevera de 80 x 185"]]) {
      const a = kitchen({ width: 5000, depth: 4500 }), b = kitchen({ width: 5000, depth: 4500 });
      const r = runCommand(a.w, a.wall("north"), text), s = runCommand(b.w, b.wall("north"), alone);
      expect(r.ok && s.ok, `${text}: ${r.message}`).toBe(true);
      expect(a.w.items.slice(0, b.w.items.length), text).toEqual(b.w.items);
      expect(isle(a.w).map((i) => i.name).sort(), text).toEqual(["Isla 1", "Isla 2", "Isla · cajonera"]);
      expect(r.message.startsWith(`${s.message} Isla de 2400 mm frente al muro norte`), text).toBe(true);
    }
  });

  it("lo demás sale igual con y sin la isla: aparatos, tomas, puente, torre, sin altos, largos y arranque", () => {
    same("cocina con nevera, lavavajillas y tomas, e isla", { appliances: [{ type: "fridge" }, { type: "dishwasher" }], outlets: true, island: true });
    same("cocina con isla sin altos", { uppers: false, island: true });
    same("cocina con nevera e isla, sin puente", { appliances: [{ type: "fridge" }], bridge: false, island: true });
    same("cocina con nevera, horno de torre e isla", { appliances: [{ type: "fridge" }, { type: "oven", tower: true }], island: true });
    same("cocina de 3 m a 50 cm de la izquierda con isla", { from: 500, length: 3000, island: true });
    same("cocina en L de 3 m y 2,5 m con isla", { length: 3000, corner: { length: 2500 }, island: true });
  });

  it("\"cocina sin isla\" y \"cocina\": sin isla, como hoy", () => {
    same("cocina sin isla", {});
    same("cocina", {});
    same("cocina con nevera pero sin isla", { appliances: [{ type: "fridge" }] });
  });

  it("con tres medidas, la isla es un mueble suelto, como hoy", () => {
    const a = kitchen({ points: false });
    const r = runCommand(a.w, a.wall("north"), "cocina con isla de 180 x 90 x 60");
    expect(r.message).toBe("Isla de 1800 x 900 x 600 mm a 1700 mm del muro norte de Cocina y a 1100 mm de su izquierda, mirando al sur.");
    expect(a.w.items.map((i) => i.name)).toEqual(["Isla"]);
    const b = kitchen({ points: false });
    expect(runCommand(b.w, b.wall("north"), "isla de 180 x 90 x 60 con 4 cajones").message).toMatch(/^Isla de 1800 x 900 x 600 mm a 1691 mm del muro norte/);
    expect(b.w.items.map((i) => i.name)).toEqual(["Isla"]);
  });

  it("con la habitación o un mueble seleccionados, lo de hoy", () => {
    // Con la habitación, "isla" es el mueble suelto en el centro del cuarto.
    const { w, room } = kitchen({ points: false });
    const whole: Selection = { kind: "room", roomId: room.id };
    for (const text of ["cocina con isla", "cocina con isla de 1,8 m", "cocina sin isla"]) {
      expect(runCommand(w, whole, text).message, text).toBe("Isla de 800 x 2000 x 500 mm a 1750 mm del muro norte de Cocina y a 1600 mm de su izquierda, mirando al sur.");
    }
    expect(w.items.map((i) => i.name)).toEqual(["Isla", "Isla", "Isla"]);
    // Con un mueble, "isla" lo lleva al centro del cuarto.
    const m = kitchen({ points: false });
    placeCabinet(m.w, { roomId: m.room.id, wall: "south", offset: 1000, name: "Mueble", params: { width: 600, height: 900, depth: 600 } });
    expect(runCommand(m.w, { kind: "item", itemId: m.w.items[0].id }, "cocina con isla").message).toBe("Mueble: en el centro de Cocina, a 1700 mm del muro sur y a 1700 mm de su izquierda.");
    expect(m.w.items).toHaveLength(1);
    void addFixture;
  });
});
