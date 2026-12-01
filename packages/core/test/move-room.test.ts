import { describe, expect, it } from "vitest";
import {
  addBlock, addOpening, addPoint, addRoom, attachRoom, checkWorld, describeRoomMove, getRoom, moveRoom, placeCabinet, quoteWorld, roomMoveLimit, runCommand, wallNeighbors,
  StaticCatalogProvider, type StaticCatalog, type World,
} from "../src/index.js";
import { readFileSync } from "node:fs";
import { salaBano } from "./plan-fixtures.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog-ejemplo.json", import.meta.url), "utf8")) as StaticCatalog;

const origins = (w: World) => Object.fromEntries(w.rooms.map((r) => [r.id, r.origin]));

describe("trasladar una habitación: escenario de referencia", () => {
  it("el Estudio suelto, 1000 al este: cambia su origen y nada más; de vuelta, el mundo queda idéntico", () => {
    const w = salaBano();
    addBlock(w, "estudio", { name: "Columna", x: 1000, z: 1000, width: 300, depth: 300 });
    addPoint(w, "estudio", { kind: "light", x: 1500, z: 1500 });
    placeCabinet(w, { roomId: "estudio", wall: "west", offset: 500, gap: 800, name: "Mesa", params: { width: 1200, height: 750, depth: 600 } });
    const before = JSON.stringify(w);
    const m = moveRoom(w, "estudio", 1000, 0);
    expect(describeRoomMove(m)).toBe("Estudio se movió 1000 mm al este.");
    expect(origins(w)).toEqual({ sala: [0, 0], bano: [5150, 0], estudio: [9000, 0] });
    // Lo de dentro se mide desde su esquina: no cambia.
    expect(JSON.stringify({ ...w, rooms: w.rooms.map((r) => ({ ...r, origin: [0, 0] })) })).toBe(JSON.stringify({ ...JSON.parse(before), rooms: JSON.parse(before).rooms.map((r: object) => ({ ...r, origin: [0, 0] })) }));
    moveRoom(w, "estudio", -1000, 0);
    expect(JSON.stringify(w)).toBe(before);
  });

  it("el Estudio 3000 al oeste se montaría sobre el Baño (y la Sala): no cambia nada y dice hasta dónde, 1050 (7850 − 6800)", () => {
    const w = salaBano(), before = JSON.stringify(w);
    // La huella del Estudio va de x 7850; la del Baño termina en 5150 + 1500 + 150 = 6800.
    expect(() => moveRoom(w, "estudio", -3000, 0)).toThrow("Así Estudio se montaría sobre los muros de Baño: puedes moverla hasta 1050 mm al oeste.");
    expect(JSON.stringify(w)).toBe(before);
    expect(roomMoveLimit(w, "estudio", -3000, 0)).toMatchObject({ dx: -1050, dz: 0 });
    // Hasta 1050 sí: queda muro con muro junto al Baño (cada una con el suyo) y puede volver, porque ninguno es de grosor 0.
    moveRoom(w, "estudio", -1050, 0);
    expect(wallNeighbors(w, getRoom(w, "estudio"), "west").map((n) => n.room.id)).toEqual(["bano"]);
    moveRoom(w, "estudio", 1050, 0);
    expect(JSON.stringify(w)).toBe(before);
  });

  it("el Baño a lo largo de su muro compartido: hasta 500 al sur (la puerta de la Sala, z 500…1300, sigue dando entera a él); sin la puerta, hasta 1950", () => {
    const w = salaBano();
    expect(() => moveRoom(w, "bano", 0, 501)).toThrow("Así la puerta del muro este de Sala daría solo en parte a Baño: puedes moverla hasta 500 mm al sur.");
    expect(describeRoomMove(moveRoom(w, "bano", 0, 500))).toBe("Baño se movió 500 mm al sur.");
    expect(origins(w).bano).toEqual([5150, 500]);
    // Sin la puerta manda el muro de grosor 0: la Sala lo cubre de z −150 a 4150 (con sus muros) y el Baño mide 2200: 4150 − 2200 = 1950.
    const v = salaBano();
    v.rooms[0].openings = [];
    expect(() => moveRoom(v, "bano", 0, 1951)).toThrow('Baño comparte su muro oeste con Sala. Para moverla sola, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta 1950 mm al sur, o di "muévela con sus vecinas".');
    moveRoom(v, "bano", 0, 1950);
    expect(() => moveRoom(v, "bano", 0, -2101)).toThrow("hasta 2100 mm al norte");
    // Una ventana en el muro compartido cuenta igual, con su nombre.
    const x = salaBano();
    x.rooms[0].openings = [];
    addOpening(x, "sala", { wall: "east", type: "window", offset: 1000, width: 1000, height: 1000, sill: 1000 });
    expect(() => moveRoom(x, "bano", 0, 1500)).toThrow("Así la ventana del muro este de Sala daría solo en parte a Baño: puedes moverla hasta 1000 mm al sur.");
  });

  it("el Baño 500 al este se despega: no se puede, y el mensaje da lo que sí se puede a lo largo (500 al sur, 150 al norte)", () => {
    const w = salaBano(), before = JSON.stringify(w);
    expect(() => moveRoom(w, "bano", 500, 0)).toThrow('Baño comparte su muro oeste con Sala. Para moverla sola, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta 500 mm al sur o 150 mm al norte, o di "muévela con sus vecinas".');
    expect(JSON.stringify(w)).toBe(before);
    // Arrastrando en diagonal se queda a lo largo del muro.
    expect(roomMoveLimit(w, "bano", 500, 300)).toMatchObject({ dx: 0, dz: 300 });
  });

  it("con sus vecinas, 500 al este: se mueven la Sala y el Baño juntos; el Estudio no", () => {
    const w = salaBano();
    expect(describeRoomMove(moveRoom(w, "bano", 500, 0, { withNeighbors: true }))).toBe("Sala y Baño se movieron 500 mm al este.");
    expect(origins(w)).toEqual({ sala: [500, 0], bano: [5650, 0], estudio: [8000, 0] });
    // Con 1000 más, la huella del Baño (de 5650 + 1650 = 7300 a 8300) pisaría la del Estudio (desde 7850): hasta 550.
    expect(() => moveRoom(w, "sala", 1000, 0, { withNeighbors: true })).toThrow("Así Baño se montaría sobre los muros de Estudio: puedes moverla hasta 550 mm al este.");
  });

  it("la Sala, en la que se apoya el Baño, tampoco se despega sola: a lo largo hasta 150 al sur o 500 al norte", () => {
    const w = salaBano();
    expect(() => moveRoom(w, "sala", 500, 0)).toThrow('Sala comparte su muro este con Baño. Para moverla sola, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta 150 mm al sur o 500 mm al norte, o di "muévela con sus vecinas".');
    // 300 al norte: el Baño sigue cubierto (la Sala, con sus muros, va de z −450 a 3850) y la puerta (z 200…1000) sigue dando a él.
    moveRoom(w, "sala", 0, -300);
    expect(origins(w).sala).toEqual([0, -300]);
  });

  it("una puerta tampoco pasa a dar a la vecina por correrla a lo largo: así siempre se puede volver", () => {
    const v = salaBano();
    v.rooms[0].openings = [];
    v.rooms = v.rooms.filter((r) => r.id !== "bano");
    // El Patio se apoya en el muro norte de la Sala desde x 1000; la puerta del muro norte (x 0…800) da afuera.
    addOpening(v, "sala", { wall: "north", type: "door", offset: 0, width: 800, height: 2050 });
    attachRoom(v, { name: "Patio", width: 2000, depth: 1500, to: "sala", side: "north", shift: 1000 });
    // Corriendo la Sala al este, a 200 la puerta llega al borde del Patio; más allá daría a él, primero a medias.
    expect(() => moveRoom(v, "sala", 1500, 0)).toThrow("Así la puerta del muro norte de Sala daría solo en parte a Patio: puedes moverla hasta 200 mm al este.");
    const before = JSON.stringify(v);
    moveRoom(v, "sala", 200, 0);
    moveRoom(v, "sala", -200, 0);
    expect(JSON.stringify(v)).toBe(before);
  });

  it("toda la casa se mueve junta, sin revisar nada entre ellas", () => {
    const w = salaBano();
    expect(describeRoomMove(moveRoom(w, "bano", -1000, 0, { all: true }))).toBe("Toda la casa se movió 1000 mm al oeste.");
    expect(origins(w)).toEqual({ sala: [-1000, 0], bano: [4150, 0], estudio: [7000, 0] });
  });
});

describe("trasladar una habitación: casos raros", () => {
  /** Cocina con el Baño pegado al este y el Patio pegado al sur: vecinas en dos lados. */
  function three(): World {
    const w = createWorld3();
    attachRoom(w, { name: "Baño", width: 1500, depth: 2000, to: "cocina", side: "east" });
    attachRoom(w, { name: "Patio", width: 3000, depth: 2000, to: "cocina", side: "south" });
    return w;
  }
  function createWorld3(): World {
    const w: World = { version: 1, name: "Casa", rooms: [], items: [] };
    addRoom(w, { name: "Cocina", width: 4000, depth: 3000 });
    return w;
  }

  it("una habitación con vecinas en dos lados no se mueve sola hacia ningún lado; con sus vecinas, sí", () => {
    const w = three(), before = JSON.stringify(w);
    expect(() => moveRoom(w, "cocina", 0, -200)).toThrow('Cocina comparte su muro sur con Patio y no se puede mover sola sin despegarse: di "muévela con sus vecinas".');
    expect(() => moveRoom(w, "cocina", 200, 0)).toThrow("Cocina comparte su muro este con Baño");
    expect(JSON.stringify(w)).toBe(before);
    expect(describeRoomMove(moveRoom(w, "cocina", 0, -200, { withNeighbors: true }))).toBe("Toda la casa se movió 200 mm al norte.");
  });

  it("una vecina que se apoya en ella: el Patio se corre a lo largo del muro sur de la Cocina, pero sin salirse de él", () => {
    const w = three();
    // El Patio (3000 de ancho) bajo la Cocina (con sus muros, de x −150 a 4150): de 0 puede ir hasta 1150 al este y 150 al oeste.
    expect(() => moveRoom(w, "patio", 0, 300)).toThrow('Patio comparte su muro norte con Cocina. Para moverla sola, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta 1150 mm al este o 150 mm al oeste, o di "muévela con sus vecinas".');
    moveRoom(w, "patio", 1150, 0);
    expect(getRoom(w, "patio").origin).toEqual([1150, 3150]);
  });

  it("una casa de antes con dos habitaciones montadas: se puede mover mientras no se monte más", () => {
    const w = salaBano();
    // La Vieja (huella x 7350…8650, z 2850…4150) ya pisa la esquina del Estudio (hasta z 3150) en 800 x 300.
    addRoom(w, { name: "Vieja", width: 1000, depth: 1000, origin: [7500, 3000] });
    expect(() => moveRoom(w, "vieja", -100, -100)).toThrow("Así Vieja se montaría sobre");
    expect(() => moveRoom(w, "vieja", 100, 100)).not.toThrow();
  });

  it("mover y volver deja el JSON idéntico; una habitación suelta da el mismo checkWorld y la misma cotización", async () => {
    const w = salaBano();
    placeCabinet(w, { roomId: "estudio", wall: "north", offset: 0, name: "Armario", params: { width: 800, height: 2000, depth: 500, doors: 2, shelves: 3 } });
    addOpening(w, "estudio", { wall: "south", type: "door", offset: 500, width: 800, height: 2050 });
    const before = JSON.stringify(w);
    const issues = (x: World) => JSON.stringify(checkWorld(x));
    const providers = [new StaticCatalogProvider(catalog as StaticCatalog)];
    const q0 = await quoteWorld(w, providers, undefined, { today: "2026-12-01" });
    const i0 = issues(w);
    moveRoom(w, "estudio", 700, -400);
    expect(issues(w)).toBe(i0);
    expect(JSON.stringify(await quoteWorld(w, providers, undefined, { today: "2026-12-01" }))).toBe(JSON.stringify(q0));
    moveRoom(w, "estudio", -700, 400);
    expect(JSON.stringify(w)).toBe(before);
  });
});

describe("trasladar una habitación: órdenes", () => {
  it("mueve la habitación, muévela, con sus vecinas y toda la casa", () => {
    const w = salaBano();
    const R = (roomId: string) => ({ kind: "room", roomId }) as const;
    expect(runCommand(w, R("estudio"), "mueve la habitación 1 m al este")).toMatchObject({ ok: true, message: "Estudio se movió 1000 mm al este.", select: R("estudio") });
    expect(runCommand(w, R("bano"), "muévela 50 cm al sur").message).toBe("Baño se movió 500 mm al sur.");
    expect(runCommand(w, R("bano"), "muévela con sus vecinas 2 m al norte").message).toBe("Sala y Baño se movieron 2000 mm al norte.");
    expect(runCommand(w, R("bano"), "mueve toda la casa 1 m al oeste").message).toBe("Toda la casa se movió 1000 mm al oeste.");
    expect(runCommand(w, { kind: "world" }, "mueve toda la casa 1 m al este").message).toBe("Toda la casa se movió 1000 mm al este.");
    // Con un muro seleccionado, "mueve el cuarto" sigue sin correr el muro ni trasladar nada: se traslada con la habitación seleccionada.
    expect(runCommand(w, { kind: "wall", roomId: "estudio", wall: "north" }, "mueve el cuarto 1 m al sur")).toMatchObject({ ok: false, understood: false });
    expect(origins(w)).toEqual({ sala: [0, -2000], bano: [5150, -1500], estudio: [9000, 0] });
    expect(runCommand(w, R("bano"), "muévela 1 m al este")).toMatchObject({ ok: false, understood: true });
  });

  it("muévela con un mueble, un macizo, una abertura o un punto seleccionado sigue siendo de esa cosa", () => {
    const w = salaBano();
    addBlock(w, "sala", { name: "Columna", x: 2000, z: 1500, width: 300, depth: 300 });
    addPoint(w, "sala", { kind: "light", x: 2500, z: 2000 });
    addPoint(w, "sala", { kind: "outlet", wall: "north", offset: 1000 });
    expect(runCommand(w, { kind: "item", itemId: "bajo" }, "muévelo 20 cm a la derecha").message).toBe("Bajo: ahora de 1200 a 2000 mm en el muro sur.");
    expect(runCommand(w, { kind: "block", roomId: "sala", blockId: "columna" }, "muévela 20 cm al este").message).toMatch(/^Columna: a 2200 mm del muro oeste/);
    expect(runCommand(w, { kind: "opening", roomId: "sala", openingId: "door-east" }, "muévela 20 cm a la derecha").message).toBe("Puerta: a 700 mm de la izquierda.");
    const light = getRoom(w, "sala").points!.find((p) => p.kind === "light")!, outlet = getRoom(w, "sala").points!.find((p) => p.kind === "outlet")!;
    expect(runCommand(w, { kind: "point", roomId: "sala", pointId: light.id }, "muévela 50 cm al sur").message).toMatch(/a 2500 mm del muro oeste y 2500 del norte/);
    expect(runCommand(w, { kind: "point", roomId: "sala", pointId: outlet.id }, "muévela 20 cm a la derecha").message).toMatch(/a 1200 mm de la izquierda/);
    expect(origins(w)).toEqual({ sala: [0, 0], bano: [5150, 0], estudio: [8000, 0] });
  });
});
