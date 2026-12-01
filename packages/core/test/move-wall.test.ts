import { describe, expect, it } from "vitest";
import {
  addBlock, addOpening, addPoint, addRoom, adjacentWall, attachRoom, blockBox, buildKitchen, checkWorld, createWorld, describeWallMove, getRoom, itemBox, moveWall, placeCabinet, planFloor,
  pointPosition, runCommand, updateRoom, wallPoint, type AABB, type Selection, type WallSide, type World,
} from "../src/index.js";
import { reference } from "./plan-fixtures.js";

/** Dónde está cada cosa en la casa, en mm del mundo. `onWall` dice si va en ese muro (y por tanto se va con él). */
function places(world: World): Map<string, { box: number[]; room: string; wall?: WallSide; loose?: boolean }> {
  const out = new Map<string, { box: number[]; room: string; wall?: WallSide; loose?: boolean }>();
  const flat = (b: AABB) => [...b.min, ...b.max].map((v) => Math.round(v * 1000) / 1000);
  for (const i of world.items) out.set(`item:${i.id}`, { box: flat(itemBox(getRoom(world, i.roomId), i)), room: i.roomId, wall: i.wall, loose: !!i.gap });
  for (const r of world.rooms) {
    for (const o of r.openings) out.set(`opening:${r.id}:${o.id}`, { box: [...wallPoint(r, o.wall, o.offset, o.sill, 0), ...wallPoint(r, o.wall, o.offset + o.width, o.sill + o.height, 0)], room: r.id, wall: o.wall });
    for (const b of r.blocks ?? []) out.set(`block:${r.id}:${b.id}`, { box: flat(blockBox(r, b)), room: r.id });
    for (const p of r.points ?? []) out.set(`point:${r.id}:${p.id}`, { box: pointPosition(r, p), room: r.id, wall: p.kind === "light" ? undefined : p.wall });
  }
  return out;
}

const NORMAL: Record<WallSide, [number, number]> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

/** Lo que va en el muro corrido (de la habitación o de su vecina) se traslada `delta`; lo demás queda igual. */
function expectOnlyWallMoved(before: World, after: World, roomId: string, wall: WallSide, delta: number): void {
  const nb = adjacentWall(before, getRoom(before, roomId), wall);
  const a = places(before), b = places(after);
  expect([...b.keys()]).toEqual([...a.keys()]);
  const [nx, nz] = NORMAL[wall];
  for (const [k, p] of a) {
    const q = b.get(k)!;
    const moves = !p.loose && ((p.room === roomId && p.wall === wall) || (!!nb && p.room === nb.room.id && p.wall === nb.wall));
    const shifted = p.box.map((v, i) => (moves ? v + (i % 3 === 0 ? nx : i % 3 === 2 ? nz : 0) * delta : v));
    expect(q.box, k).toEqual(shifted);
  }
}

const codes = (w: World) => checkWorld(w).filter((i) => ["items-overlap", "blocks-door", "hits-block"].includes(i.code)).map((i) => i.message).sort();

describe("correr un muro: escenario de referencia", () => {
  it("muro este de la Cocina 30 cm hacia afuera: la Cocina crece, el Baño se achica, la puerta se va con el muro y lo demás no se mueve", () => {
    const w = reference(), before = reference();
    const m = moveWall(w, "cocina", "east", 300);
    expect(describeWallMove(m)).toBe("Muro este corrido 300 mm hacia afuera: Cocina queda de 4300 x 3000; Baño queda de 1200 x 2200.");
    expect(w.rooms[0]).toMatchObject({ origin: [0, 0], width: 4300, depth: 3000 });
    expect(w.rooms[1]).toMatchObject({ origin: [4450, 0], width: 1200, depth: 2200, wallThickness: { west: 0 } });
    // La puerta: mismo offset desde el norte, ahora en x = 4300; el bajo, la ventana y la columna, iguales.
    expect(w.rooms[0].openings).toEqual(before.rooms[0].openings);
    expect(wallPoint(w.rooms[0], "east", 500, 0, 0)).toEqual([4300, 0, 500]);
    expect(w.items).toEqual(before.items);
    expect(w.rooms[0].blocks).toEqual(before.rooms[0].blocks);
    expectOnlyWallMoved(before, w, "cocina", "east", 300);
    expect(adjacentWall(w, w.rooms[0], "east")).toMatchObject({ room: { id: "bano" }, wall: "west" });
  });

  it("muro oeste de la Cocina 30 cm hacia afuera: cambia el origen y las medidas desde el oeste, pero todo sigue en su sitio", () => {
    const w = reference(), before = reference();
    moveWall(w, "cocina", "west", 300);
    expect(w.rooms[0]).toMatchObject({ origin: [-300, 0], width: 4300 });
    // El bajo pasa de 0 a 300 desde la izquierda del muro norte, la ventana de 1500 a 1800 y la columna de 2000 a 2300 desde el oeste.
    expect(w.items[0].offset).toBe(300);
    expect(w.rooms[0].openings.find((o) => o.wall === "north")!.offset).toBe(1800);
    expect(w.rooms[0].blocks![0].x).toBe(2300);
    // La puerta del muro este se mide desde el norte: no cambia.
    expect(w.rooms[0].openings.find((o) => o.wall === "east")!.offset).toBe(500);
    expectOnlyWallMoved(before, w, "cocina", "west", 300);
    expect(w.rooms[1]).toEqual(before.rooms[1]);
  });

  it("de ida y vuelta queda idéntico; desde la vecina da lo mismo que desde la dueña", () => {
    for (const [room, wall] of [["cocina", "east"], ["cocina", "west"], ["cocina", "north"], ["cocina", "south"], ["bano", "east"], ["bano", "south"], ["bano", "west"]] as [string, WallSide][]) {
      for (const d of [100, -100, 250]) {
        const w = reference();
        // Cuando la ida se puede, la vuelta también, y deja el mismo JSON.
        try { moveWall(w, room, wall, d); } catch { expect(JSON.stringify(w)).toBe(JSON.stringify(reference())); continue; }
        moveWall(w, room, wall, -d);
        expect(JSON.stringify(w), `${room} ${wall} ${d}`).toBe(JSON.stringify(reference()));
      }
    }
    const a = reference(), b = reference();
    moveWall(a, "cocina", "east", 300);
    moveWall(b, "bano", "west", -300);
    expect(b).toEqual(a);
  });

  it("no gana solapes ni puertas tapadas, y el piso se recalcula solo", () => {
    const w = reference();
    runCommand(w, { kind: "room", roomId: "cocina" }, "piso de porcelanato 60 x 60");
    const tiles = planFloor(w.rooms[0], w.rooms[0].floor!).tilesToBuy;
    const before = codes(w);
    moveWall(w, "cocina", "south", 600);
    expect(codes(w)).toEqual(before);
    expect(planFloor(w.rooms[0], w.rooms[0].floor!).tilesToBuy).toBeGreaterThan(tiles);
  });
});

describe("correr un muro: lo que no cabe no cambia nada", () => {
  it("un mueble que quedaría cruzado: error con números", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Dormitorio", width: 4000, depth: 3000 });
    placeCabinet(w, { roomId: "dormitorio", wall: "north", offset: 2800, name: "Armario", params: { width: 800, height: 2000, depth: 500, doors: 2 } });
    const snap = JSON.stringify(w);
    expect(() => moveWall(w, "dormitorio", "east", -600)).toThrow("Así el muro este quedaría cruzando Armario: muévelo antes o corre el muro hasta 400 mm hacia adentro.");
    expect(JSON.stringify(w)).toBe(snap);
    // Pegado a la esquina, el muro no se puede correr ni un milímetro hacia adentro.
    placeCabinet(w, { roomId: "dormitorio", wall: "south", offset: 0, name: "Cómoda", params: { width: 600, height: 800, depth: 450 } });
    expect(() => moveWall(w, "dormitorio", "east", -10)).toThrow("Así el muro este quedaría cruzando Cómoda: muévelo antes.");
    // Lo que va pegado al muro que se corre no puede quedar más hondo que el cuarto.
    const narrow = createWorld("Angosto");
    addRoom(narrow, { name: "Pasillo", width: 3000, depth: 900 });
    placeCabinet(narrow, { roomId: "pasillo", wall: "north", offset: 0, name: "Zapatero", params: { width: 800, height: 900, depth: 600 } });
    expect(() => moveWall(narrow, "pasillo", "north", -350)).toThrow("Así Zapatero no cabría en Pasillo, que quedaría de 550 mm desde ese muro, y el mueble mide 600 mm de fondo: muévelo antes o corre el muro hasta 300 mm hacia adentro.");
  });

  it("la vecina por debajo de 500, la habitación por debajo de 500 y una abertura que se saldría", () => {
    const w = reference();
    expect(() => moveWall(w, "cocina", "east", 1200)).toThrow("Así Baño quedaría de 300 x 2200 mm, y lo mínimo son 500 mm por lado: corre el muro hasta 1000 mm hacia afuera.");
    expect(() => moveWall(w, "bano", "east", -1100)).toThrow("Así Baño quedaría de 400 x 2200 mm, y lo mínimo son 500 mm por lado: corre el muro hasta 1000 mm hacia adentro.");
    expect(() => moveWall(w, "cocina", "east", -2000)).toThrow("Así el muro este quedaría cruzando la ventana del muro norte: muévela antes o corre el muro hasta 1300 mm hacia adentro.");
    expect(JSON.stringify(w)).toBe(JSON.stringify(reference()));
  });

  it("macizos, luces y puntos de otros muros no se dejan cruzar", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    addBlock(w, "sala", { name: "Columna", x: 3000, z: 1000, width: 300, depth: 300 });
    expect(() => moveWall(w, "sala", "east", -800)).toThrow("Así el muro este quedaría cruzando Columna: muévela antes o corre el muro hasta 700 mm hacia adentro.");
    addPoint(w, "sala", { kind: "light", x: 2000, z: 2500 });
    expect(() => moveWall(w, "sala", "south", -600)).toThrow("Así el muro sur quedaría cruzando Luz: muévela antes o corre el muro hasta 500 mm hacia adentro.");
    addPoint(w, "sala", { kind: "outlet", wall: "north", offset: 300 });
    expect(() => moveWall(w, "sala", "west", -400)).toThrow("Así el muro oeste quedaría cruzando Toma: muévela antes o corre el muro hasta 250 mm hacia adentro.");
    // Pegado al muro que se corre, un muro bajo se queda en su sitio: correr ese muro hacia adentro lo cruzaría.
    addBlock(w, "sala", { name: "Muro bajo", x: 0, z: 2000, width: 600, depth: 100, height: 900 });
    expect(() => moveWall(w, "sala", "west", -50)).toThrow("Así el muro oeste quedaría cruzando Muro bajo: muévelo antes.");
  });

  it("un mueble suelto no deja que el muro lo alcance; su separación cambia lo que se corrió", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 4000 });
    const isla = placeCabinet(w, { roomId: "cocina", wall: "north", offset: 1500, gap: 1500, name: "Isla", params: { width: 1200, height: 900, depth: 600 } });
    const box = itemBox(w.rooms[0], isla);
    moveWall(w, "cocina", "north", 200);
    expect(w.items[0].gap).toBe(1700);
    expect(itemBox(w.rooms[0], w.items[0])).toEqual(box);
    expect(() => moveWall(w, "cocina", "north", -1700)).toThrow("Así el muro norte quedaría cruzando Isla: muévelo antes o corre el muro hasta 1699 mm hacia adentro.");
  });

  it("otra habitación que no es vecina: no se monta", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "A", width: 3000, depth: 3000 });
    addRoom(w, { name: "B", width: 3000, depth: 3000, origin: [3800, 0] });
    // A 500 los dos muros quedarían pegados (150 + 150): pasarían a ser uno, y correrlo de vuelta movería a las dos. Hasta 494 sí.
    expect(() => moveWall(w, "a", "east", 600)).toThrow("Así A y B quedarían pegadas y su muro pasaría a ser uno solo: corre el muro hasta 494 mm hacia afuera.");
    moveWall(w, "a", "east", 494);
    expect(w.rooms[0].width).toBe(3494);
    expect(adjacentWall(w, w.rooms[0], "east")).toBeNull();
    moveWall(w, "a", "east", -494);
    expect(w.rooms[0].width).toBe(3000);
    // Dos habitaciones que ya eran vecinas así, con muro propio cada una, corren el muro juntas.
    const v = createWorld("Casa");
    addRoom(v, { name: "A", width: 3000, depth: 3000 });
    addRoom(v, { name: "B", width: 3000, depth: 3000, origin: [3300, 0] });
    moveWall(v, "a", "east", 200);
    expect(v.rooms[1]).toMatchObject({ origin: [3500, 0], width: 2800 });
  });

  it("un muro que toca a dos vecinas no se corre, desde ninguno de los lados", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 3000 });
    attachRoom(w, { name: "Baño", width: 1500, depth: 1400, to: "cocina", side: "east" });
    attachRoom(w, { name: "Ropas", width: 1500, depth: 1450, to: "cocina", side: "east", shift: 1550 });
    const msg = "No se puede correr: el muro este de Cocina da a 2 habitaciones (Baño y Ropas). Por ahora solo se corre un muro que da a una sola.";
    expect(() => moveWall(w, "cocina", "east", 100)).toThrow(msg);
    expect(() => moveWall(w, "bano", "west", -100)).toThrow(msg);
    // Los otros muros del Baño sí: el este lo corre solo a él.
    moveWall(w, "bano", "east", 200);
    expect(w.rooms[1].width).toBe(1700);
  });

  it("un mueble del muro que se corre no se encima con otro, no se mete en un macizo ni tapa una puerta", () => {
    // El Armario va en el muro norte; la Isla, suelta frente al muro sur, de z 900 a 1200.
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 3000, depth: 1500 });
    placeCabinet(w, { roomId: "cocina", wall: "north", offset: 2200, name: "Armario", params: { width: 800, height: 2000, depth: 600 } });
    placeCabinet(w, { roomId: "cocina", wall: "south", offset: 0, gap: 300, name: "Isla", params: { width: 1000, height: 900, depth: 300 } });
    const snap = JSON.stringify(w);
    expect(() => moveWall(w, "cocina", "north", -800)).toThrow("Así Armario y Isla quedarían encimados: mueve uno antes o corre el muro hasta 301 mm hacia adentro.");
    expect(JSON.stringify(w)).toBe(snap);
    // Un bajo del muro norte que bajaría hasta una columna.
    const c = createWorld("Casa");
    addRoom(c, { name: "Cocina", width: 3000, depth: 3000 });
    placeCabinet(c, { roomId: "cocina", wall: "north", offset: 0, name: "Bajo", params: { width: 600, height: 900, depth: 600 } });
    addBlock(c, "cocina", { name: "Columna", x: 0, z: 1000, width: 300, depth: 300 });
    expect(() => moveWall(c, "cocina", "north", -500)).toThrow("Así Bajo se metería en Columna: muévelo antes o corre el muro hasta 401 mm hacia adentro.");
    // Un bajo del muro norte, en la esquina, que bajaría hasta tapar la puerta del muro este.
    const d = createWorld("Casa");
    addRoom(d, { name: "Cocina", width: 3000, depth: 3000 });
    addOpening(d, "cocina", { wall: "east", type: "door", offset: 700, width: 800, height: 2000 });
    placeCabinet(d, { roomId: "cocina", wall: "north", offset: 2400, name: "Bajo", params: { width: 600, height: 900, depth: 600 } });
    expect(() => moveWall(d, "cocina", "north", -500)).toThrow("Así Bajo taparía la puerta del muro este: muévelo antes o corre el muro hasta 100 mm hacia adentro.");
  });

  it("vecinas con muro propio: no dejan de compartir, y una puerta de la vecina no queda cortada", () => {
    // El Dormitorio comparte con la Cocina solo 500 mm del muro este (z 2500 a 3000), con un muro de 150 de cada lado.
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 3000, depth: 3000 });
    addRoom(w, { name: "Dormitorio", width: 3000, depth: 3000, origin: [3300, 2500] });
    expect(() => moveWall(w, "cocina", "south", -450)).toThrow("Así Cocina y Dormitorio dejarían de compartir el muro este: corre el muro hasta 400 mm hacia adentro.");
    // El Baño guarda una puerta en su muro oeste, de z 2200 a 2900: el muro sur de la Cocina no puede subir más allá de ella.
    const b = createWorld("Casa");
    addRoom(b, { name: "Cocina", width: 3000, depth: 3000 });
    addRoom(b, { name: "Baño", width: 2000, depth: 2000, origin: [3300, 1000] });
    addOpening(b, "bano", { wall: "west", type: "door", offset: 100, width: 700, height: 2000 });
    expect(() => moveWall(b, "cocina", "south", -300)).toThrow("Así el muro sur quedaría cruzando la puerta de Baño: muévela antes o corre el muro hasta 100 mm hacia adentro.");
  });

  it("la vecina que solo comparte una parte: se corre para las dos, y no deja tramos sin muro", () => {
    const w = reference();
    // Correr el muro norte de la Cocina más de 150 hacia adentro dejaría sin muro el arranque del muro oeste del Baño.
    expect(() => moveWall(w, "cocina", "north", -300)).toThrow("Así parte del muro oeste de Baño quedaría sin muro, porque ese muro es de la habitación vecina y no llega hasta allá: corre el muro hasta 150 mm hacia adentro.");
    // Y el muro sur del Baño no puede bajar más allá del muro de la Cocina (3000 + 150).
    expect(() => moveWall(w, "bano", "south", 1000)).toThrow("corre el muro hasta 950 mm hacia afuera.");
  });
});

describe("correr un muro: los cuatro muros y una cocina armada", () => {
  function furnished(): World {
    const w = createWorld("Casa");
    addRoom(w, { name: "Sala", width: 5000, depth: 4000 });
    for (const wall of ["north", "east", "south", "west"] as WallSide[]) {
      addOpening(w, "sala", { wall, type: wall === "south" ? "door" : "window", offset: 1000, width: 800, height: wall === "south" ? 2050 : 1000, sill: wall === "south" ? 0 : 1000 });
      placeCabinet(w, { roomId: "sala", wall, offset: 2000, name: `Mueble ${wall}`, params: { width: 600, height: 800, depth: 400 } });
      addPoint(w, "sala", { kind: "outlet", wall, offset: 3000 });
    }
    placeCabinet(w, { roomId: "sala", wall: "west", offset: 1200, gap: 1500, name: "Mesa", params: { width: 1200, height: 750, depth: 800 } });
    addBlock(w, "sala", { name: "Columna", x: 2200, z: 1800, width: 300, depth: 300 });
    addPoint(w, "sala", { kind: "light", x: 2500, z: 1000 });
    return w;
  }

  it("cada muro, hacia afuera y hacia adentro: solo se mueve lo de ese muro, y de vuelta queda igual", () => {
    for (const wall of ["north", "east", "south", "west"] as WallSide[]) for (const d of [250, -250]) {
      const w = furnished(), before = furnished();
      const issues = codes(w);
      moveWall(w, "sala", wall, d);
      expectOnlyWallMoved(before, w, "sala", wall, d);
      expect(codes(w), `${wall} ${d}`).toEqual(issues);
      moveWall(w, "sala", wall, -d);
      expect(JSON.stringify(w), `${wall} ${d}`).toBe(JSON.stringify(before));
    }
  });

  it("una cocina armada no se mueve en la casa al correr el muro de enfrente", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 3600 });
    addOpening(w, "cocina", { wall: "south", type: "door", offset: 2800, width: 800, height: 2050 });
    buildKitchen(w, { roomId: "cocina", wall: "north", appliances: [{ type: "fridge" }, { type: "dishwasher" }], island: true });
    const before = JSON.parse(JSON.stringify(w)) as World;
    const issues = codes(w);
    moveWall(w, "cocina", "south", 400);
    expectOnlyWallMoved(before, w, "cocina", "south", 400);
    expect(codes(w)).toEqual(issues);
    // Hacia adentro, hasta donde la isla deja pasar el muro.
    expect(() => moveWall(w, "cocina", "south", -2000)).toThrow(/^Así .*: muévelo antes o corre el muro hasta \d+ mm hacia adentro\.$/);
    moveWall(w, "cocina", "south", -400);
    expect(JSON.stringify(w)).toBe(JSON.stringify(before));
  });

  it("no cambia lo que hacen hoy updateRoom y attachRoom", () => {
    const w = reference();
    updateRoom(w, "cocina", { width: 4200 });
    // Cambiar el ancho a mano no lleva a la vecina: deja de ser vecina, como antes.
    expect(adjacentWall(w, w.rooms[0], "east")).toBeNull();
    expect(() => attachRoom(reference(), { name: "X", width: 1000, depth: 1000, to: "bano", side: "west" })).toThrow(/ya es compartido/);
  });
});

describe("correr un muro con palabras", () => {
  const E: Selection = { kind: "wall", roomId: "cocina", wall: "east" };
  it("las frases de la tabla", () => {
    for (const [text, delta] of [["corre el muro 30 cm hacia afuera", 300], ["agranda 30 cm", 300], ["empuja el muro 30 cm", 300], ["sácalo 30 cm", 300], ["corre el muro 20 cm hacia adentro", -200], ["achica 20 cm", -200], ["mete el muro 20 cm", -200], ["corre el muro 10 mm al este", 10], ["corre el muro 10 mm al oeste", -10], ["que la habitación mida 4,3 m de ancho", 300], ["que el cuarto mida 3800 de ancho", -200]] as [string, number][]) {
      const w = reference(), r = runCommand(w, E, text);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(r.select).toEqual(E);
      expect(w.rooms[0].width, text).toBe(4000 + delta);
      expect(w.rooms[1].width, text).toBe(1500 - delta);
    }
    const w = reference();
    expect(runCommand(w, E, "corre el muro 30 cm hacia afuera").message).toBe("Muro este corrido 300 mm hacia afuera: Cocina queda de 4300 x 3000; Baño queda de 1200 x 2200.");
  });

  it("errores claros: sin sentido, de lado, la medida del otro eje, y lo que no cabe", () => {
    const w = reference();
    expect(runCommand(w, E, "corre el muro 30 cm")).toMatchObject({ ok: false, understood: true, message: 'Dime hacia dónde: "corre el muro 30 cm hacia afuera" o "hacia adentro".' });
    expect(runCommand(w, E, "corre el muro 30 cm al norte").message).toBe("El muro este solo se corre hacia el este (afuera) o hacia el oeste (adentro).");
    expect(runCommand(w, E, "que la habitación mida 4 m de fondo").message).toBe("El fondo de Cocina se mide de norte a sur: selecciona el muro norte o el sur y dilo otra vez.");
    expect(runCommand(w, E, "que la habitación mida 4 m de ancho").message).toBe("Cocina ya mide 4000 mm de ancho.");
    expect(runCommand(w, E, "agranda 2 m")).toMatchObject({ ok: false, message: "Así Baño se quedaría sin espacio, y lo mínimo son 500 mm por lado: corre el muro hasta 1000 mm hacia afuera." });
    expect(JSON.stringify(w)).toBe(JSON.stringify(reference()));
  });

  it("no le roba frases a las órdenes de hoy", () => {
    const run = (sel: Selection, text: string) => { const w = reference(); return { r: runCommand(w, sel, text), w }; };
    expect(run(E, "grosor 20 cm").r.message).toBe("Grosor del muro este: 200 mm.");
    expect(run(E, "pon una puerta de 80 x 205 a 1 m de la izquierda").r.message).toMatch(/^Puerta de 800 x 2050 mm en el muro este/);
    expect(run(E, "agranda la puerta 10 cm").r.message).not.toMatch(/^Muro/);
    expect(run(E, "saca la ventana").r.message).not.toMatch(/^Muro/);
    expect(run(E, "sácalo").r.understood).toBe(false);
    expect(run(E, "toma a 2 m de la izquierda").r.message).toMatch(/^Toma en el muro este/);
    expect(run(E, "mueble de 80 x 90 x 50 a 1 m de la derecha").r.message).toMatch(/^Mueble de 800 x 900 x 500 mm/);
    // Con un mueble o la habitación seleccionados, las mismas palabras no corren muros.
    const item = run({ kind: "item", itemId: "bajo" }, "muévelo 30 cm a la derecha");
    expect(item.r.message).toBe("Bajo: ahora de 300 a 1100 mm en el muro norte.");
    expect(run({ kind: "room", roomId: "cocina" }, "agranda 30 cm").w.rooms[0].width).toBe(4000);
    expect(run({ kind: "item", itemId: "bajo" }, "agranda 30 cm").w.rooms[0].width).toBe(4000);
  });

  it("solo corre el muro cuando la frase habla de la habitación", () => {
    const sala = () => { const w = createWorld("Casa"); addRoom(w, { name: "Sala", width: 4000, depth: 3000 }); return w; };
    const run = (sel: Selection, text: string) => { const w = sala(), r = runCommand(w, sel, text); return { r, size: [w.rooms[0].width, w.rooms[0].depth], w }; };
    const east: Selection = { kind: "wall", roomId: "sala", wall: "east" }, north: Selection = { kind: "wall", roomId: "sala", wall: "north" }, room: Selection = { kind: "room", roomId: "sala" };
    // "que la puerta / la ventana / el armario … mida" va a su orden de antes; el cuarto no cambia.
    expect(run(east, "que la puerta mida 90 cm de ancho")).toMatchObject({ size: [4000, 3000], r: { message: "Puerta de 800 x 2050 mm en el muro este, centrada, a 1100 mm de la izquierda." } });
    expect(run(east, "que la ventana mida 1 m de ancho").r.message).toMatch(/^Ventana de 1200 x 1200 mm en el muro este/);
    expect(run(north, "que el armario tenga 50 cm de fondo")).toMatchObject({ size: [4000, 3000], r: { message: "Armario de 800 x 2000 x 500 mm en el muro norte, centrada, a 1600 mm de la izquierda." } });
    expect(run(north, "que el mesón tenga 60 cm de fondo")).toMatchObject({ size: [4000, 3000], r: { understood: false } });
    // Con la habitación seleccionada, una frase de mueble nunca corre un muro.
    expect(run(room, "que el armario del muro norte tenga 50 cm de fondo")).toMatchObject({ size: [4000, 3000], r: { message: "Armario de 800 x 2000 x 500 mm en el muro norte, centrada, a 1600 mm de la izquierda." } });
    // Sin sujeto, con "la habitación", "el cuarto" o el nombre, sí.
    for (const text of ["que mida 4,5 m de ancho", "que la habitación mida 4,5 m de ancho", "que el cuarto mida 4500 de ancho", "que la sala mida 4,5 m de ancho"]) expect(run(east, text).size, text).toEqual([4500, 3000]);
    // "Mover el cuarto" es trasladarlo entero: no corre el muro. Agrandarlo o achicarlo sí.
    for (const text of ["mueve el cuarto 1 m al norte", "corre el cuarto 50 cm al norte", "desplaza la habitación 30 cm al sur"]) expect(run(north, text), text).toMatchObject({ size: [4000, 3000], r: { understood: false } });
    expect(run(north, "agranda el cuarto 50 cm").size).toEqual([4000, 3500]);
    expect(run(north, "achica la habitación 20 cm").size).toEqual([4000, 2800]);
    // Aunque la habitación se llame Cocina, "que la cocina tenga…" sigue pidiendo la cocina de muebles, como antes. Llega hasta 3200: de ahí al muro
    // este barre la puerta del muro este (bisagra en z 500, 800 de radio).
    const k = reference(), kr = runCommand(k, { kind: "wall", roomId: "cocina", wall: "north" }, "que la cocina tenga 60 cm de fondo");
    expect(kr.message).toMatch(/^Cocina de 2400 mm en el muro norte/);
    expect([k.rooms[0].width, k.rooms[0].depth]).toEqual([4000, 3000]);
    // "pared" es femenina.
    expect(run(east, "corre la pared 30 cm hacia afuera").size).toEqual([4300, 3000]);
    expect(run(east, "empuja esta pared 30 cm").size).toEqual([4300, 3000]);
  });

  it("\"de largo\" con un muro seleccionado: su largo no cambia al correrlo, y se dice qué muro correr", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    const snap = JSON.stringify(w);
    expect(runCommand(w, { kind: "wall", roomId: "sala", wall: "north" }, "que mida 3,5 m de largo")).toMatchObject({ ok: false, understood: true, message: 'El largo del muro norte no cambia al correrlo: cambia corriendo el muro este o el oeste. Selecciona uno y di "que mida 3500 mm de ancho".' });
    expect(runCommand(w, { kind: "wall", roomId: "sala", wall: "east" }, "que la habitación mida 3,5 m de largo").message).toBe('El largo del muro este no cambia al correrlo: cambia corriendo el muro norte o el sur. Selecciona uno y di "que mida 3500 mm de fondo".');
    expect(runCommand(w, { kind: "wall", roomId: "sala", wall: "north" }, "que el muro mida 3,5 m de largo").understood).toBe(false);
    expect(JSON.stringify(w)).toBe(snap);
  });

  it("al renombrar, las comillas de dentro se quedan, y \"nombre\" no le quita frases a los muebles", () => {
    const R: Selection = { kind: "room", roomId: "cocina" };
    let w = reference();
    expect(runCommand(w, R, 'llámala <Taller> & "A"').message).toBe('Cocina ahora se llama <Taller> & "A".');
    expect(w.rooms[0].name).toBe('<Taller> & "A"');
    w = reference();
    expect(runCommand(w, R, 'llámala "Estudio".').message).toBe("Cocina ahora se llama Estudio.");
    w = reference();
    expect(runCommand(w, R, "nombre de la cocina").understood).toBe(false);
    expect(w.rooms[0].name).toBe("Cocina");
    for (const text of ["nombre Alacena", "nombre del mueble"]) {
      w = reference();
      expect(runCommand(w, R, text).message, text).toMatch(/^(Alacena|Mueble) de 800 x 2000 x 500 mm/);
      expect(w.rooms[0].name, text).toBe("Cocina");
    }
  });

  it("la habitación se renombra: llámala, nombre, renómbrala", () => {
    const w = reference(), R: Selection = { kind: "room", roomId: "cocina" };
    expect(runCommand(w, R, "llámala Estudio").message).toBe("Cocina ahora se llama Estudio.");
    expect(runCommand(w, R, "nombre Cocina").message).toBe("Estudio ahora se llama Cocina.");
    expect(runCommand(w, R, "renómbrala baño social").message).toBe("Cocina ahora se llama Baño social.");
    expect(w.rooms[0]).toMatchObject({ id: "cocina", name: "Baño social" });
    expect(runCommand(w, R, "nombre Baño")).toMatchObject({ ok: false, message: "Ya hay una habitación que se llama Baño. Escoge otro nombre." });
    expect(runCommand(w, R, "llámala Baño social").message).toBe("Baño social ya se llama así.");
    // Las órdenes de hoy siguen igual.
    expect(runCommand(w, R, "alto 2,6 m").message).toBe("Baño social: altura 2600 mm.");
  });
});
