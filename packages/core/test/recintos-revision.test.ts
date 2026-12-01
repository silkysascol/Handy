import { describe, expect, it } from "vitest";
import { salaBano } from "./plan-fixtures.js";
import {
  addBlock, addCutout, addInnerWall, addOpening, addRoom, attachRoom, blockEditProblem, blockMoveTarget, blockResizeTarget, buildPlan, createWorld, describeWorld,
  floorPieces, getRoom, moveRoom, outlinePieces, planSvg, roomMoveLimit, roomShape, runCommand, updateBlock,
  type World,
} from "../src/index.js";

const estudio = () => { const w = createWorld("C"); addRoom(w, { name: "Estudio", width: 3000, depth: 3000, height: 2400 }); return w; };
const rect = (w: World, roomId: string, id: string) => { const b = getRoom(w, roomId).blocks!.find((x) => x.id === id)!; return [b.x, b.z, b.width, b.depth]; };

describe("revisión: recortes con la habitación seleccionada siguen las órdenes de hoy", () => {
  it("si la frase da la distancia a un muro del otro eje, el macizo va ahí, como antes", () => {
    for (const [text, at] of [
      ["recorta 1 x 1 m a 0 del muro norte y 0 del muro oeste", [0, 0]],
      ["recorta 1 x 1 contra el muro este a 0 del muro sur", [2000, 2000]],
      ["recorte de 50 x 50 cm pegado al muro sur a 1 m del muro este", [1500, 2500]],
    ] as const) {
      const w = estudio();
      expect(runCommand(w, { kind: "room", roomId: "estudio" }, text).ok, text).toBe(true);
      const b = getRoom(w, "estudio").blocks![0];
      expect([b.name, b.x, b.z], text).toEqual(["Esquina cerrada", ...at]);
    }
    // Sin la distancia del otro eje, la colocación nueva: centrado en el muro.
    const w = estudio();
    runCommand(w, { kind: "room", roomId: "estudio" }, "recorte de 1 x 1 al centro del muro norte");
    expect(rect(w, "estudio", "recorte")).toEqual([1000, 0, 1000, 1000]);
  });

  it("un recorte dicho así tampoco parte la habitación ni tapa la puerta de la vecina", () => {
    const w = estudio(), before = JSON.stringify(w);
    const r = runCommand(w, { kind: "room", roomId: "estudio" }, "recorta 1 x 3 m a 0 del muro norte y 1 m del muro oeste");
    expect([r.ok, r.message]).toEqual([false, "Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones."]);
    expect(JSON.stringify(w)).toBe(before);
    // La puerta de la Sala da al Baño en z 500…1300 de su muro oeste.
    const v = salaBano(), was = JSON.stringify(v);
    const s = runCommand(v, { kind: "room", roomId: "bano" }, "recorta 0,6 x 0,9 m a 0 del muro norte y 0 del muro oeste");
    expect([s.ok, s.message]).toEqual([false, "El recorte taparía la puerta del muro oeste (es de Sala). Muévela o quítala primero."]);
    expect(JSON.stringify(v)).toBe(was);
  });
});

describe("revisión: habitaciones con forma desde cero", () => {
  it("dónde va la habitación vale también después del recorte", () => {
    for (const text of ["dormitorio en L de 4 x 4 sin la esquina noroeste de 1,5 x 1,5 al sur de la sala", "dormitorio en L de 4 x 4 al sur de la sala sin la esquina noroeste de 1,5 x 1,5"]) {
      const w = salaBano();
      const r = runCommand(w, { kind: "world" }, text);
      expect(r.message, text).toBe("Dormitorio: 4000 x 4000 x 2400 mm, al sur de Sala, compartiendo su muro sur. Queda en L, con un recorte de 1500 x 1500 mm en la esquina noroeste.");
      const d = getRoom(w, "dormitorio");
      expect([d.origin, d.wallThickness.north, d.blocks!.map((b) => [b.x, b.z, b.width, b.depth])], text).toEqual([[0, 4150], 0, [[0, 0, 1500, 1500]]]);
    }
  });

  it("la esquina se lee también sin artículo o como 'recortada'; dos muros o dos tamaños en una orden se dicen y no crean nada", () => {
    for (const text of ["sala en L de 5 x 4 sin esquina noreste de 2 x 1,5", "sala en L de 5 x 4 con la esquina noreste recortada 2 x 1,5"]) {
      const w = createWorld("C");
      const r = runCommand(w, { kind: "world" }, text);
      expect(r.message, text).toBe("Sala: 5000 x 4000 x 2400 mm. Queda en L, con un recorte de 2000 x 1500 mm en la esquina noreste.");
      expect(getRoom(w, "sala").blocks).toEqual([{ id: "recorte", name: "Recorte", x: 3000, z: 0, width: 2000, depth: 1500 }]);
    }
    for (const text of [
      "habitación en U de 5 x 4 con un recorte de 2 x 1 al centro del muro norte y otro de 2 x 1 al centro del muro sur",
      "habitación en T de 6 x 4 sin las esquinas suroeste de 2 x 1,5 y sureste de 1 x 1",
    ]) {
      const w = createWorld("C");
      const r = runCommand(w, { kind: "world" }, text);
      expect([r.ok, w.rooms.length], text).toEqual([false, 0]);
      expect(r.message, text).toMatch(/^Con una orden/);
    }
  });

  it("dos recortes de esquina que se tocan no hacen una T: el contorno lo dice", () => {
    const w = createWorld("C");
    const r = runCommand(w, { kind: "world" }, "habitación en T de 5 x 4 sin las esquinas noroeste y noreste de 2,5 x 1");
    expect(r.message).toBe("Habitación 1: 5000 x 4000 x 2400 mm. Queda con dos recortes de 2500 x 1000 mm en las esquinas noroeste y noreste. Ojo: pediste en T.");
    expect(roomShape(w.rooms[0])).toBe("otra");
    expect(describeWorld(w)).not.toContain("en T");
    // 2000 x 1500 y 3000 x 1000 en las esquinas del norte: se tocan en x 2000 (una L escalonada), tampoco es T.
    const v = createWorld("C");
    addRoom(v, { name: "Sala", width: 5000, depth: 4000 });
    addCutout(v, "sala", { x: 0, z: 0, width: 2000, depth: 1500 });
    addCutout(v, "sala", { x: 2000, z: 0, width: 3000, depth: 1000 });
    expect(roomShape(getRoom(v, "sala"))).toBe("otra");
    // Con piso entre los dos sí es T.
    const t = createWorld("C");
    addRoom(t, { name: "Sala", width: 5000, depth: 4000 });
    addCutout(t, "sala", { x: 0, z: 0, width: 2000, depth: 1000 });
    addCutout(t, "sala", { x: 3000, z: 0, width: 2000, depth: 1000 });
    expect(roomShape(getRoom(t, "sala"))).toBe("T");
  });
});

describe("revisión: muros interiores con órdenes", () => {
  const sala = () => { const w = createWorld("C"); addRoom(w, { name: "Sala", width: 5000, depth: 4000 }); return w; };
  it("el grosor también va antes de la palabra, 'de alto' no es el largo y 'desde la pared' vale", () => {
    const say = (text: string) => { const w = sala(); const r = runCommand(w, { kind: "room", roomId: "sala" }, text); return { r, b: getRoom(w, "sala").blocks?.[0] }; };
    expect(say("muro interior de 2 m de largo y 15 cm de grosor desde el muro norte a 1,5 m del muro oeste").b).toMatchObject({ x: 1500, z: 0, width: 150, depth: 2000, kind: "wall" });
    expect(say("tabique de 2 m con 20 cm de grosor desde el muro norte a 1 m del muro oeste").b).toMatchObject({ x: 1000, z: 0, width: 200, depth: 2000 });
    const tall = say("tabique de 2 m de alto desde el muro norte a 1 m del muro oeste");
    expect([tall.r.ok, tall.b, tall.r.message]).toEqual([false, undefined, 'Un muro interior va hasta el techo. Dime cuánto mide de largo: "muro interior de 2 m desde el muro norte a 1,5 m del muro oeste", o "de muro a muro".']);
    expect(say("tabique de 2 m de largo y 2 m de alto desde el muro norte a 1 m del muro oeste").r.message).toContain("Va hasta el techo.");
    expect(say("muro interior de 2 m desde la pared norte a 1,5 m de la pared oeste").b).toMatchObject({ x: 1500, z: 0, width: 100, depth: 2000 });
  });

  it("'muro' a secas no crea un muro interior", () => {
    for (const text of ["un muro de 2 m", "muro de 10 cm de grosor"]) {
      const w = sala();
      const r = runCommand(w, { kind: "room", roomId: "sala" }, text);
      // Como antes: no se entiende (no pregunta por un muro interior) y no crea nada.
      expect([r.understood, getRoom(w, "sala").blocks], text).toEqual([false, undefined]);
    }
  });

  it("un muro interior cambiado con órdenes tampoco tapa la puerta de la vecina", () => {
    const w = salaBano();
    addInnerWall(w, "bano", { x: 300, z: 900, length: 1000, along: "x" });
    const before = JSON.stringify(w);
    expect(() => updateBlock(w, "bano", "muro-interior", { x: 0 })).toThrow("Muro interior taparía la puerta del muro oeste (es de Sala).");
    expect(() => updateBlock(w, "bano", "muro-interior", { width: 200 })).toThrow("Un muro interior mide al menos 300 mm de largo; este mediría 200.");
    expect(JSON.stringify(w)).toBe(before);
  });
});

describe("revisión: editar macizos en el plano sigue las reglas de crearlos", () => {
  it("un recorte del Baño no tapa la puerta de la Sala (z 500…1300 de su muro oeste) ni arrastrándolo ni estirándolo", () => {
    const w = salaBano();
    addCutout(w, "bano", { x: 0, z: 0, width: 600, depth: 400 });
    const r = blockResizeTarget(w, "bano", "recorte", "south", 900);
    expect(r).toEqual({ rect: { x: 0, z: 0, width: 600, depth: 500 }, problem: "Recorte taparía la puerta del muro oeste (es de Sala). Muévela o quítala primero." });
    const v = salaBano();
    addCutout(v, "bano", { x: 0, z: 1500, width: 600, depth: 500 });
    expect(blockMoveTarget(v, "bano", "recorte", 0, 400)).toEqual({ x: 0, z: 1300, problem: "Recorte taparía la puerta del muro oeste (es de Sala). Muévela o quítala primero." });
    // Un muro interior del Baño arrastrado hasta el muro compartido se queda en la rejilla, antes de tocarlo.
    const m = salaBano();
    addInnerWall(m, "bano", { x: 300, z: 900, length: 1000, along: "x" });
    expect(blockMoveTarget(m, "bano", "muro-interior", 0, 900)).toEqual({ x: 10, z: 900, problem: "Muro interior taparía la puerta del muro oeste (es de Sala). Muévela o quítala primero." });
    expect(blockResizeTarget(m, "bano", "muro-interior", "west", 0).problem).toMatch(/^Muro interior taparía la puerta del muro oeste/);
  });

  it("un recorte o una columna estirados no parten la habitación; un muro interior sí llega de muro a muro", () => {
    const w = estudio();
    addCutout(w, "estudio", { x: 1000, z: 0, width: 500, depth: 1000 });
    expect(blockResizeTarget(w, "estudio", "recorte", "south", 3000)).toEqual({ rect: { x: 1000, z: 0, width: 500, depth: 2990 }, problem: "Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones." });
    const c = estudio();
    addBlock(c, "estudio", { name: "Columna", x: 1000, z: 1000, width: 300, depth: 300 });
    updateBlock(c, "estudio", "columna", blockResizeTarget(c, "estudio", "columna", "north", 0).rect);
    expect(rect(c, "estudio", "columna")).toEqual([1000, 0, 300, 1300]);
    expect(blockResizeTarget(c, "estudio", "columna", "south", 3000).problem).toBe("Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones.");
    const m = estudio();
    addInnerWall(m, "estudio", { x: 1000, z: 0, length: 2000, along: "z" });
    expect(blockResizeTarget(m, "estudio", "muro-interior", "south", 3000)).toEqual({ rect: { x: 1000, z: 0, width: 100, depth: 3000 } });
  });

  it("el tirador de un muro interior no lo deja más corto que 300 ni lo voltea", () => {
    const w = createWorld("C");
    addRoom(w, { name: "Sala", width: 5000, depth: 4000 });
    addInnerWall(w, "sala", { x: 1500, z: 0, length: 2000, along: "z" });
    expect(blockResizeTarget(w, "sala", "muro-interior", "south", 60)).toEqual({ rect: { x: 1500, z: 0, width: 100, depth: 300 }, problem: "Un muro interior mide al menos 300 mm de largo." });
    addInnerWall(w, "sala", { x: 3500, z: 1500, length: 2000, along: "z" });
    expect(blockResizeTarget(w, "sala", "muro-interior-2", "north", 3460).rect).toEqual({ x: 3500, z: 3200, width: 100, depth: 300 });
    // La misma regla que al crearlo, para cualquier rectángulo nuevo.
    expect(blockEditProblem(w, "sala", "muro-interior", { x: 1500, z: 0, width: 100, depth: 200 })).toBe("Un muro interior mide al menos 300 mm de largo; este mediría 200.");
  });

  it("lo último que cabe cae en la rejilla de 10 mm, salvo que quede pegado a una cara", () => {
    // Una columna arrastrada en diagonal contra un recorte: z queda pegada a su cara (1000) y x en la rejilla (1730, no 1733).
    const w = salaBano();
    addCutout(w, "sala", { x: 1000, z: 0, width: 1500, depth: 1000 });
    addBlock(w, "sala", { name: "Columna", x: 1500, z: 2000, width: 300, depth: 300 });
    expect(blockMoveTarget(w, "sala", "columna", 1850, 500)).toEqual({ x: 1730, z: 1000, problem: "Columna se cruza con Recorte." });
    // Un muro interior estirado contra la puerta del muro sur (x 3200…4000): hasta z 3990, no a 1 mm del muro.
    const v = salaBano();
    addOpening(v, "sala", { wall: "south", type: "door", offset: 1000, width: 800, height: 2050 });
    addInnerWall(v, "sala", { x: 3500, z: 1500, length: 1500, along: "z" });
    expect(blockResizeTarget(v, "sala", "muro-interior", "south", 4000, { from: 3000 }).rect).toEqual({ x: 3500, z: 1500, width: 100, depth: 2490 });
    // Si no se puede mover nada, se queda donde estaba aunque estuviera fuera de la rejilla (no se corre hacia atrás).
    const o = estudio();
    addBlock(o, "estudio", { name: "Columna", x: 1003, z: 1007, width: 300, depth: 300 });
    addBlock(o, "estudio", { name: "Macizo", x: 1303, z: 500, width: 300, depth: 2000 });
    expect(blockMoveTarget(o, "estudio", "columna", 1400, 1052)).toEqual({ x: 1003, z: 1007, problem: "Columna se cruza con Macizo." });
    // El Estudio en diagonal contra el Baño: pegado en x (1050, cara con cara) y en la rejilla en z.
    const r = roomMoveLimit(salaBano(), "estudio", -1500, 139);
    expect([r.dx, r.dz]).toEqual([-1050, 90]);
  });
});

describe("revisión: trasladar", () => {
  it("el Baño no se corre 1500 al sur: la puerta de la Sala daría solo en parte a él", () => {
    const w = salaBano(), before = JSON.stringify(w);
    expect(() => moveRoom(w, "bano", 0, 1500)).toThrow("Así la puerta del muro este de Sala daría solo en parte a Baño: puedes moverla hasta 500 mm al sur.");
    expect(JSON.stringify(w)).toBe(before);
  });

  it("con sus vecinas, desde la última de una cadena de cuatro, se mueve toda la cadena (no solo las vecinas directas)", () => {
    const w = createWorld("C");
    addRoom(w, { name: "A", width: 2000, depth: 2000 });
    attachRoom(w, { name: "B", width: 2000, depth: 2000, to: "a", side: "east" });
    attachRoom(w, { name: "C", width: 2000, depth: 2000, to: "b", side: "east" });
    attachRoom(w, { name: "D", width: 2000, depth: 2000, to: "c", side: "east" });
    addRoom(w, { name: "E", width: 2000, depth: 2000, origin: [12000, 0] });
    const m = moveRoom(w, "d", 0, 500, { withNeighbors: true });
    expect(m.rooms.map((r) => r.id)).toEqual(["a", "b", "c", "d"]);
    expect(w.rooms.map((r) => r.origin)).toEqual([[0, 500], [2150, 500], [4300, 500], [6450, 500], [12000, 0]]);
  });

  it("sin hacia dónde se pregunta con un ejemplo", () => {
    for (const text of ["corre la habitación 50 cm", "muévela 50 cm"]) {
      const w = estudio();
      const r = runCommand(w, { kind: "room", roomId: "estudio" }, text);
      expect([r.ok, r.understood, r.message], text).toEqual([false, true, 'Dime hacia dónde: "muévela 50 cm al sur". Puede ser al norte, al sur, al este o al oeste.']);
    }
  });
});

describe("revisión: el plano", () => {
  it("un muro bajo o un poyo pegado al muro no cambia el dibujo del piso", () => {
    for (const [name, b] of [
      ["Muro bajo", { x: 0, z: 1200, width: 5000, depth: 100, height: 1000 }],
      ["Muro bajo", { x: 1000, z: 0, width: 100, depth: 1500, height: 1000 }],
      ["Poyo", { x: 0, z: 0, width: 800, depth: 600, height: 900 }],
    ] as const) {
      const w = createWorld("C");
      addRoom(w, { name: "Sala", width: 5000, depth: 4000 });
      addBlock(w, "sala", { name, ...b });
      const room = buildPlan(w).rooms[0];
      expect([room.outline, room.shape, floorPieces(getRoom(w, "sala")).length], name).toEqual([undefined, undefined, 1]);
      expect(planSvg(w)).toContain('<title>Sala</title><rect x="0" y="0" width="5000" height="4000"/>');
      // El contorno libre (el de freePerimeter) sí lo descuenta, como siempre.
      expect(outlinePieces(getRoom(w, "sala")).length).toBeGreaterThanOrEqual(1);
    }
  });

  it("en un recinto partido por muros interiores, la etiqueta va en el pedazo mayor aunque el centro caiga en otro", () => {
    const w = createWorld("C");
    addRoom(w, { name: "Sala", width: 8000, depth: 4000 });
    // Tres pedazos: x 0…3000 (el mayor), 3100…5800 (donde está el centro, x 4000) y 5900…8000.
    addInnerWall(w, "sala", { x: 3000, z: 0, length: 4000, along: "z" });
    addInnerWall(w, "sala", { x: 5800, z: 0, length: 4000, along: "z" });
    const room = buildPlan(w).rooms[0];
    expect(room.outline!.length).toBe(3);
    expect(room.label.at[0]).toBeLessThan(3000);
  });
});
