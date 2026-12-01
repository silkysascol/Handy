import { describe, expect, it } from "vitest";
import {
  addBlock, addOpening, addRoom, attachRoom, buildKitchen, buildPlan, checkWorld, createWorld, describeDoor, describeWorld, doorSweep, doorSweeps, effectiveOpenings,
  exportGltf, freeWallRuns, getRoom, itemBox, moveWall, openingAt, openingProblem, placeCabinet, planSvg, runCommand, sweepReach, sweepsOverlap, updateOpening,
  type DoorHinge, type DoorSwing, type Selection, type WallSide, type World,
} from "../src/index.js";

/** El escenario de referencia de las puertas: Cocina con Baño al este, la puerta entre las dos y un bajo en la esquina noreste. */
function scene(): World {
  const w = createWorld("Casa");
  addRoom(w, { name: "Cocina", width: 4000, depth: 3000, height: 2400, wallThickness: 150 });
  attachRoom(w, { name: "Baño", width: 1500, depth: 2200, to: "cocina", side: "east", shift: 0 });
  addOpening(w, "cocina", { wall: "east", type: "door", offset: 500, width: 800, height: 2050 });
  placeCabinet(w, { roomId: "cocina", wall: "north", offset: 3200, name: "Bajo 2", params: { width: 800, height: 900, depth: 600, doors: 2 } });
  return w;
}
const DOOR: Selection = { kind: "opening", roomId: "cocina", openingId: "door-east" };
const swingIssues = (w: World) => checkWorld(w).filter((i) => i.code === "door-swing");
const sweepOf = (w: World) => doorSweeps(w)[0];

describe("puertas con lado y sentido: escenario de referencia", () => {
  it("sin bisagra ni sentido: abre hacia la Cocina con la bisagra al norte, y el bajo queda en el barrido", () => {
    const w = scene();
    // Mirando el muro este desde la Cocina, la izquierda es el norte: la bisagra va en z 500, en la cara de la Cocina (x 4000).
    // La hoja abierta mira al oeste (hacia dentro) y la cerrada va al sur, hasta z 1300: el barrido es x 3200…4000, z 500…1300.
    expect(sweepOf(w)).toEqual({ roomId: "cocina", openingId: "door-east", wall: "east", into: "cocina", intoWall: "east", center: [4000, 500], radius: 800, open: [-1, 0], shut: [0, 1], top: 2050 });
    // El bajo va de x 3200 a 4000 y de z 0 a 618 (600 de caja y 18 de puertas): ocupa los primeros 118 mm del vano junto a la bisagra,
    // en todo el largo de la hoja. Toca la bisagra misma: le quita los 800 mm del radio.
    expect(sweepReach(sweepOf(w), [3200, 0, 4000, 618])).toBe(800);
    expect(swingIssues(w)).toEqual([{ level: "warning", code: "door-swing", itemId: "bajo-2", roomId: "cocina", doors: [{ roomId: "cocina", openingId: "door-east" }], message: "Bajo 2 queda donde abre la puerta del muro este de Cocina: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera, hazla corrediza o mueve el mueble." }]);
    // El arco del plano es el mismo barrido, y se pinta de color de aviso.
    const door = buildPlan(w).openings[0];
    expect(door).toMatchObject({ leaf: [[4000, 500], [3200, 500]], arc: { center: [4000, 500], radius: 800, from: [3200, 500], to: [4000, 1300], sweep: 0 }, into: "cocina", clash: true });
    expect(planSvg(w)).toContain('class="plan-opening plan-door plan-clash"');
  });

  it("con la bisagra a la derecha sigue tocando: el bajo entra 118 mm en el arco", () => {
    const w = scene();
    expect(runCommand(w, DOOR, "bisagra a la derecha").message).toBe("Puerta del muro este: abre hacia Cocina, bisagra a la derecha mirando desde Cocina.");
    // La bisagra pasa a z 1300 y la hoja cerrada va al norte. La esquina del bajo más cercana, (4000, 618), queda a 1300 − 618 = 682 de ella.
    expect(sweepOf(w)).toMatchObject({ center: [4000, 1300], open: [-1, 0], shut: [0, -1] });
    expect(sweepReach(sweepOf(w), [3200, 0, 4000, 618])).toBe(800 - 682);
    expect(swingIssues(w)).toHaveLength(1);
  });

  it("que abra hacia el Baño: el barrido pasa al Baño, desde su cara, y ahí no toca nada", () => {
    const w = scene();
    expect(runCommand(w, DOOR, "que abra hacia el baño").message).toBe("Puerta del muro este: abre hacia Baño, bisagra a la izquierda mirando desde Cocina.");
    expect(getRoom(w, "cocina").openings[0]).toMatchObject({ swing: "out" });
    // La bisagra sigue en el extremo norte, ahora en la cara del Baño (x 4150): el barrido es x 4150…4950, z 500…1300, dentro del Baño.
    expect(sweepOf(w)).toMatchObject({ into: "bano", intoWall: "west", center: [4150, 500], open: [1, 0], shut: [0, 1] });
    expect(swingIssues(w)).toEqual([]);
    expect(buildPlan(w).openings[0]).toMatchObject({ leaf: [[4150, 500], [4950, 500]], arc: { center: [4150, 500], from: [4950, 500], to: [4150, 1300], sweep: 1 } });
  });

  it("corrediza: sin barrido ni arco, la hoja recta a trazos pegada al muro", () => {
    const w = scene();
    // Hacia la izquierda (el norte) solo hay 500 mm de muro: la hoja de 800 no corre entera, y la respuesta lo dice.
    expect(runCommand(w, DOOR, "que sea corrediza").message).toBe('Puerta del muro este: corrediza, la hoja corre hacia la izquierda mirando desde Cocina. Ojo: a la izquierda solo hay 500 mm de muro y la hoja mide 800. Di "cambia la bisagra" para que corra hacia la derecha.');
    expect(doorSweeps(w)).toEqual([]);
    expect(swingIssues(w)).toEqual([]);
    let door = buildPlan(w).openings[0];
    // Corre hacia la izquierda (el norte), a 50 mm de la cara de la Cocina, y se dibuja solo hasta el extremo del muro: de z 500 a z 0,
    // sin cruzar el muro norte.
    expect(door).toMatchObject({ slide: true, leaf: [[3950, 500], [3950, 0]] });
    expect(door.arc).toBeUndefined();
    const svg = planSvg(w);
    expect(svg).toContain('<line class="plan-leaf plan-slide" x1="3950" y1="500" x2="3950" y2="0"/>');
    expect(svg).not.toContain('class="plan-swing"');
    // Con la bisagra a la derecha corre hacia el sur, donde sí cabe: la hoja entera, de z 1300 a z 2100, y sin el "Ojo".
    expect(runCommand(w, DOOR, "cambia la bisagra").message).toBe("Puerta del muro este: corrediza, la hoja corre hacia la derecha mirando desde Cocina.");
    door = buildPlan(w).openings[0];
    expect(door).toMatchObject({ slide: true, leaf: [[3950, 1300], [3950, 2100]] });
    runCommand(w, DOOR, "bisagra a la izquierda");
    expect(runCommand(w, DOOR, "que gire").message).toBe("Puerta del muro este: abre hacia Cocina, bisagra a la izquierda mirando desde Cocina.");
  });

  it("la herramienta Puerta: un clic en la banda del muro este a 2000 del norte, del lado del Baño", () => {
    const w = scene();
    // La banda es la del muro este de la Cocina (x 4000…4150; del lado del Baño mide 0). x 4120 está en la mitad del lado del Baño.
    const d = openingAt(w, 4120, 2000, "door")!;
    // Centrada en el puntero: de 1600 a 2400. La esquina más cercana es la del sur (600 contra 1600), pero abre hacia el Baño, que por dentro
    // llega solo hasta z 2200: con la bisagra en z 2400 la hoja abierta quedaría fuera de él. La bisagra va en la punta que da al Baño, z 1600: la izquierda.
    expect(d).toEqual({ roomId: "cocina", wall: "east", type: "door", offset: 1600, width: 800, height: 2050, sill: 0, length: 3000, hinge: "left", swing: "out", into: "bano" });
    addOpening(w, "cocina", { wall: "east", type: "door", offset: d.offset, width: d.width, height: d.height, hinge: d.hinge, swing: d.swing });
    expect(doorSweeps(w)[1]).toMatchObject({ into: "bano", center: [4150, 1600], open: [1, 0], shut: [0, 1] });
    getRoom(w, "cocina").openings.pop();
    // Donde el Baño cubre las dos puntas (de 1300 a 2100), la bisagra va a la esquina más cercana, como siempre: la del sur, la derecha.
    expect(openingAt(w, 4120, 1700, "door")).toMatchObject({ offset: 1300, hinge: "right", swing: "out" });
    // Más al sur (de 2100 a 2900) solo la punta norte da al Baño: la izquierda.
    expect(openingAt(w, 4120, 2500, "door")).toMatchObject({ offset: 2100, hinge: "left", swing: "out" });
    // Del lado de la Cocina abriría hacia ella.
    expect(openingAt(w, 4030, 2000, "door")).toMatchObject({ offset: 1600, swing: "in", into: "cocina" });
    // Sobre la puerta que ya está: no cabe.
    expect(openingAt(w, 4075, 900, "door")!.problem).toBe("Se monta sobre la puerta que va de 500 a 1300 mm en ese muro.");
    // Cerca de un extremo se pega a él; más allá, se sale del muro.
    expect(openingAt(w, 4075, 2620, "door")).toMatchObject({ offset: 2200, hinge: "right" });
    expect(openingAt(w, 4075, 2620, "door")!.problem).toBeUndefined();
    expect(openingAt(w, 4075, 2700, "door")!.problem).toBe("Se sale del muro este: iría de 2300 a 3100 mm y el muro mide 3000.");
    // Fuera de los muros no hay nada que poner.
    expect(openingAt(w, 2000, 1500, "door")).toBeNull();
  });
});

describe("barrido y arco del plano: cuatro muros, dos bisagras, tres sentidos", () => {
  // Una habitación suelta de 4000 x 3000 con Cuarto al norte, Patio al este, Sala al sur y Estudio al oeste: cada muro compartido.
  function box(): World {
    const w = createWorld("Casa");
    addRoom(w, { name: "Centro", width: 4000, depth: 3000, wallThickness: 150, origin: [0, 0] });
    attachRoom(w, { name: "Cuarto", width: 4000, depth: 2000, to: "centro", side: "north" });
    attachRoom(w, { name: "Patio", width: 2000, depth: 3000, to: "centro", side: "east" });
    attachRoom(w, { name: "Sala", width: 4000, depth: 2000, to: "centro", side: "south" });
    attachRoom(w, { name: "Estudio", width: 2000, depth: 3000, to: "centro", side: "west" });
    return w;
  }
  // A mano: el extremo izquierdo de cada puerta (offset 1000, ancho 800), mirando desde el Centro, y hacia dónde va el muro y hacia dentro.
  const LEFT_END: Record<WallSide, [number, number]> = { north: [1000, 0], east: [4000, 1000], south: [3000, 3000], west: [0, 2000] };
  const ALONG: Record<WallSide, [number, number]> = { north: [1, 0], east: [0, 1], south: [-1, 0], west: [0, -1] };
  const INWARD: Record<WallSide, [number, number]> = { north: [0, 1], east: [-1, 0], south: [0, -1], west: [1, 0] };
  const NEXT: Record<WallSide, string> = { north: "cuarto", east: "patio", south: "sala", west: "estudio" };

  for (const wall of ["north", "east", "south", "west"] as WallSide[]) for (const hinge of ["left", "right"] as DoorHinge[]) for (const swing of ["in", "out", "slide"] as DoorSwing[]) {
    it(`${wall}, bisagra ${hinge}, ${swing}`, () => {
      const w = box();
      addOpening(w, "centro", { wall, type: "door", offset: 1000, width: 800, height: 2050, hinge, swing });
      const room = getRoom(w, "centro");
      const s = doorSweep(w, room, { ...room.openings[0], ownerRoomId: "centro" });
      const op = buildPlan(w).openings[0];
      if (swing === "slide") { expect(s).toBeNull(); expect(op.arc).toBeUndefined(); expect(op.slide).toBe(true); return; }
      const [ax, az] = ALONG[wall], [ix, iz] = INWARD[wall];
      const end = LEFT_END[wall];
      const hingeAt: [number, number] = hinge === "left" ? end : [end[0] + ax * 800, end[1] + az * 800];
      // Hacia afuera, la bisagra pasa a la cara de la vecina: 150 más allá.
      const center: [number, number] = swing === "in" ? hingeAt : [hingeAt[0] - ix * 150, hingeAt[1] - iz * 150];
      const open: [number, number] = swing === "in" ? [ix, iz] : [-ix, -iz];
      const shut: [number, number] = hinge === "left" ? [ax, az] : [-ax, -az];
      expect(s).toMatchObject({ center, radius: 800, open: open.map((v) => v + 0), shut: shut.map((v) => v + 0), into: swing === "in" ? "centro" : NEXT[wall] });
      // El arco del plano: mismo centro y radio, de la hoja abierta a la cerrada.
      expect(op.arc).toMatchObject({ center, radius: 800, from: [center[0] + open[0] * 800, center[1] + open[1] * 800], to: [center[0] + shut[0] * 800, center[1] + shut[1] * 800] });
      expect(op.leaf).toEqual([center, [center[0] + open[0] * 800, center[1] + open[1] * 800]]);
      // Vista desde la vecina: bisagra y sentido al revés, el mismo barrido.
      const nb = getRoom(w, NEXT[wall]);
      const seen = effectiveOpenings(w, nb, ({ north: "south", south: "north", east: "west", west: "east" } as const)[wall]).find((o) => o.ownerRoomId === "centro")!;
      expect([seen.hinge, seen.swing]).toEqual([hinge === "left" ? "right" : "left", swing === "in" ? "out" : "in"]);
      expect(doorSweep(w, nb, seen)).toEqual(s);
      // Y desde la vecina, la misma puerta guardada allá con esos valores da el mismo barrido.
      const twin = box();
      const tw = getRoom(twin, NEXT[wall]);
      addOpening(twin, tw.id, { wall: seen.wall, type: "door", offset: seen.offset, width: 800, height: 2050, hinge: seen.hinge, swing: seen.swing });
      expect(doorSweeps(twin)[0]).toMatchObject({ center, open: open.map((v) => v + 0), shut: shut.map((v) => v + 0), into: s!.into });
    });
  }
});

describe("aviso door-swing: otros casos", () => {
  function kitchen(): World {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 3000, wallThickness: 150 });
    return w;
  }

  it("dos puertas que se cruzan al abrir chocan; si una abre hacia afuera ya no", () => {
    const w = kitchen();
    // Dos puertas junto a la esquina sureste: una en el muro este y otra en el muro sur.
    addOpening(w, "cocina", { wall: "east", type: "door", offset: 2100, width: 800, height: 2050 });
    addOpening(w, "cocina", { wall: "south", type: "door", offset: 100, width: 800, height: 2050 });
    // Este: z 2100…2900, bisagra al norte (z 2100), barre x 3200…4000, z 2100…2900. Sur: x 3100…3900, bisagra al este (x 3900), barre x 3100…3900, z 2200…3000.
    const [e, s] = doorSweeps(w);
    expect([e.center, s.center]).toEqual([[4000, 2100], [3900, 3000]]);
    expect(sweepsOverlap(e, s)).toBeGreaterThan(100000);
    expect(swingIssues(w).map((i) => i.message)).toEqual(["La puerta del muro este y la del muro sur de Cocina chocan al abrir."]);
    expect(buildPlan(w).openings.map((o) => o.clash)).toEqual([true, true]);
    runCommand(w, { kind: "opening", roomId: "cocina", openingId: "door-south" }, "cambia la bisagra");
    // Con la bisagra en x 3100 sigue barriendo x 3100…3900, z 2200…3000: se cruza todavía con la del este cerca de (3300, 2300).
    expect(swingIssues(w)).toHaveLength(1);
    runCommand(w, { kind: "opening", roomId: "cocina", openingId: "door-south" }, "que abra hacia afuera");
    expect(swingIssues(w)).toEqual([]);
    // Dos puertas lado a lado en el mismo muro, con las bisagras juntas, solo se tocan en una línea: no chocan.
    const side = kitchen();
    addOpening(side, "cocina", { wall: "north", type: "door", offset: 1000, width: 800, height: 2050, hinge: "right" });
    addOpening(side, "cocina", { wall: "north", type: "door", offset: 1800, width: 800, height: 2050 });
    expect(swingIssues(side)).toEqual([]);
  });

  it("lo colgado por encima de la puerta no cuenta; lo colgado por debajo de su alto sí", () => {
    const w = kitchen();
    addOpening(w, "cocina", { wall: "east", type: "door", offset: 0, width: 800, height: 2050 });
    placeCabinet(w, { roomId: "cocina", wall: "north", offset: 3600, elevation: 2050, name: "Repisa alta", params: { width: 400, height: 300, depth: 300 } });
    expect(swingIssues(w)).toEqual([]);
    placeCabinet(w, { roomId: "cocina", wall: "north", offset: 3200, elevation: 1500, name: "Alto", params: { width: 400, height: 500, depth: 350 } });
    expect(swingIssues(w).map((i) => i.itemId)).toEqual(["alto"]);
  });

  it("un electrodoméstico y un macizo en el barrido avisan, cada uno una vez", () => {
    const w = kitchen();
    addOpening(w, "cocina", { wall: "south", type: "door", offset: 1000, width: 900, height: 2050 });
    // Sur, de x 2100 a 3000 (desde la izquierda, que mirando al sur es el este); bisagra en x 3000, barre x 2100…3000, z 2100…3000.
    placeCabinet(w, { roomId: "cocina", wall: "west", offset: 0, gap: 2300, name: "Nevera", params: { width: 700, height: 1800, depth: 650 }, appliance: { type: "fridge" } });
    addBlock(w, "cocina", { name: "Columna", x: 2400, z: 2500, width: 200, depth: 200 });
    expect(swingIssues(w).map((i) => i.message)).toEqual([
      "Nevera queda donde abre la puerta del muro sur de Cocina: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera, hazla corrediza o mueve el electrodoméstico.",
      "Columna queda donde abre la puerta del muro sur de Cocina: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera o hazla corrediza.",
    ]);
    // Hacia afuera, a un muro sin vecina, abre al exterior: no se revisa.
    updateOpening(w, "cocina", "door-south", { swing: "out" });
    expect(doorSweeps(w)[0].into).toBeNull();
    expect(swingIssues(w)).toEqual([]);
  });

  it("mundos de hoy: sin bisagra ni sentido se dibujan y se revisan como antes; la descripción solo cambia si se dijo", () => {
    const w = scene();
    const doorLines = () => describeWorld(w).split("\n").filter((l) => / puerta \d/.test(l));
    expect(doorLines()).toEqual([
      "- muro este (east): largo 3000, grosor 150, compartido con Baño (su muro oeste); puerta 800x2050 en 500–1300",
      "- muro oeste (west): largo 2200, grosor 0, compartido con Cocina (su muro este); puerta 800x2050 en 900–1700 (id door-east, guardada en cocina)",
    ]);
    runCommand(w, DOOR, "que abra hacia el baño");
    // Vista desde el Baño, la bisagra queda a la derecha.
    expect(doorLines()).toEqual([
      "- muro este (east): largo 3000, grosor 150, compartido con Baño (su muro oeste); puerta 800x2050 en 500–1300, abre hacia Baño, bisagra a la izquierda",
      "- muro oeste (west): largo 2200, grosor 0, compartido con Cocina (su muro este); puerta 800x2050 en 900–1700 (id door-east, guardada en cocina), abre hacia Baño, bisagra a la derecha",
    ]);
    const gltf = JSON.parse(exportGltf(w)) as { nodes: { name: string; extras?: { handy?: { openings?: unknown[] } } }[] };
    expect(gltf.nodes.find((n) => n.name === "Cocina")!.extras!.handy!.openings).toEqual([{ id: "door-east", type: "door", wall: "east", offsetMm: 500, widthMm: 800, heightMm: 2050, sillMm: 0, hinge: "left", swing: "out" }]);
  });

  it("correr un muro conserva la bisagra y el sentido, y el barrido se va con él", () => {
    const w = scene();
    runCommand(w, DOOR, "que abra hacia el baño");
    runCommand(w, DOOR, "bisagra a la derecha");
    const before = { ...getRoom(w, "cocina").openings[0] };
    moveWall(w, "cocina", "east", 300);
    expect(getRoom(w, "cocina").openings[0]).toEqual(before);
    // El muro se corrió 300 al este: la cara del Baño pasa de 4150 a 4450.
    expect(sweepOf(w)).toMatchObject({ into: "bano", center: [4450, 1300], open: [1, 0], shut: [0, -1] });
    // Y desde el Baño se corre igual.
    moveWall(w, "bano", "west", 100);
    expect(getRoom(w, "cocina").openings[0]).toEqual(before);
    expect(sweepOf(w).center).toEqual([4350, 1300]);
  });
});

describe("cocina automática junto a una puerta", () => {
  it("la fila no entra en el barrido de una puerta del muro vecino; si la puerta abre hacia afuera, llega a la esquina como hoy", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 3000, wallThickness: 150 });
    // Puerta en el muro este, pegada a la esquina noreste: barre x 3200…4000, z 0…800.
    addOpening(w, "cocina", { wall: "east", type: "door", offset: 0, width: 800, height: 2050 });
    expect(freeWallRuns(w, "cocina", { swingDepth: 618 }).filter((r) => r.wall === "north")).toEqual([{ wall: "north", from: 0, to: 3200, length: 3200 }]);
    const { plan } = buildKitchen(w, { roomId: "cocina", wall: "north" });
    expect(plan.from + plan.length).toBe(3200);
    expect(swingIssues(w)).toEqual([]);
    // Sin franja (como lo describe el mundo), el tramo es el de hoy.
    expect(freeWallRuns(createWithDoor("out"), "cocina").filter((r) => r.wall === "north")).toEqual([{ wall: "north", from: 0, to: 4000, length: 4000 }]);
    const out = createWithDoor("out");
    expect((() => { const { plan: p } = buildKitchen(out, { roomId: "cocina", wall: "north" }); return p.from + p.length; })()).toBe(4000);
  });

  it("la isla no se pone en el barrido: guarda 900 o el ancho de la hoja frente a cada puerta", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4200, depth: 4600, wallThickness: 150 });
    // Puerta del muro sur, casi al centro: su barrido llega 900 hacia el norte desde su cara, en x 1650…2550.
    addOpening(w, "cocina", { wall: "south", type: "door", offset: 1650, width: 900, height: 2050 });
    const { items } = buildKitchen(w, { roomId: "cocina", wall: "north", island: true });
    const island = items.filter((i) => i.gap);
    expect(island.length).toBeGreaterThan(0);
    for (const i of island) { const b = itemBox(getRoom(w, "cocina"), i); expect(sweepReach(sweepOf(w), [b.min[0], b.min[2], b.max[0], b.max[2]]), i.name).toBe(0); }
    expect(swingIssues(w)).toEqual([]);
  });
});

function createWithDoor(swing: DoorSwing): World {
  const w = createWorld("Casa");
  addRoom(w, { name: "Cocina", width: 4000, depth: 3000, wallThickness: 150 });
  addOpening(w, "cocina", { wall: "east", type: "door", offset: 0, width: 800, height: 2050, swing });
  return w;
}

describe("órdenes de puerta", () => {
  it("con una puerta seleccionada: sentido, bisagra, corrediza y batiente", () => {
    const w = scene();
    const say = (t: string) => runCommand(w, DOOR, t).message;
    const now = () => { const o = getRoom(w, "cocina").openings[0]; return [o.hinge ?? "-", o.swing ?? "-"].join(" "); };
    expect([say("que abra hacia afuera"), now()]).toEqual(["Puerta del muro este: abre hacia Baño, bisagra a la izquierda mirando desde Cocina.", "- out"]);
    expect([say("ábrela hacia adentro"), now()]).toEqual(["Puerta del muro este: abre hacia Cocina, bisagra a la izquierda mirando desde Cocina.", "- in"]);
    expect([say("que abra para el otro lado"), now()]).toEqual(["Puerta del muro este: abre hacia Baño, bisagra a la izquierda mirando desde Cocina.", "- out"]);
    expect([say("que abra para el otro lado"), now()][1]).toBe("- in");
    expect([say("que abra hacia el baño"), now()][1]).toBe("- out");
    // Nombrar la habitación la deja abriendo hacia ella, aunque ya lo hiciera.
    expect([say("que abra hacia el baño"), now()][1]).toBe("- out");
    expect([say("hacia la cocina"), now()][1]).toBe("- in");
    expect([say("bisagra a la derecha"), now()][1]).toBe("right in");
    expect([say("bisagra a la izquierda"), now()][1]).toBe("left in");
    expect([say("cambia la bisagra"), now()][1]).toBe("right in");
    expect([say("cambia el lado"), now()][1]).toBe("left in");
    expect([say("voltéala"), now()][1]).toBe("right in");
    expect([say("corrediza"), now()][1]).toBe("right slide");
    expect([say("puerta corredera"), now()][1]).toBe("right slide");
    expect(say("que abra para el otro lado")).toBe('Es corrediza: no abre hacia ningún lado. Di "que gire" para que vuelva a abrir girando.');
    expect([say("batiente"), now()][1]).toBe("right in");
    expect([say("que sea corrediza"), now()][1]).toBe("right slide");
    expect([say("que gire"), now()][1]).toBe("right in");
    expect(runCommand(w, DOOR, "que abra hacia la sala")).toMatchObject({ ok: false, message: 'Esa puerta da a Cocina y a Baño: di "que abra hacia Baño" o "que abra hacia Cocina".' });
    // Lo de siempre sigue igual.
    expect(say("muévela 20 cm a la derecha")).toBe("Puerta: a 700 mm de la izquierda.");
    expect(say("90 x 210")).toBe("Puerta: 900 x 2100 mm.");
    expect(describeDoor(w, "cocina", "door-east")).toBe("Puerta del muro este: abre hacia Cocina, bisagra a la derecha mirando desde Cocina.");
  });

  it("con una ventana o un paso: solo las puertas abren", () => {
    const w = scene();
    addOpening(w, "cocina", { wall: "north", type: "window", offset: 1000, width: 1200, height: 1000, sill: 1000 });
    addOpening(w, "cocina", { wall: "west", type: "pass", offset: 1000, width: 900, height: 2100 });
    for (const [id, what] of [["window-north", "una ventana"], ["pass-west", "un paso"]]) {
      const sel: Selection = { kind: "opening", roomId: "cocina", openingId: id };
      for (const t of ["que abra hacia afuera", "bisagra a la derecha", "corrediza"]) expect(runCommand(w, sel, t)).toMatchObject({ ok: false, understood: true, message: `Solo las puertas abren: ${what} no tiene bisagra ni sentido de giro.` });
    }
    expect(() => addOpening(w, "cocina", { wall: "west", type: "window", offset: 0, width: 600, height: 600, hinge: "right" })).toThrow("Solo las puertas tienen bisagra y sentido de giro: una ventana no abre.");
    expect(() => updateOpening(w, "cocina", "pass-west", { swing: "out" })).toThrow("Solo las puertas tienen bisagra y sentido de giro: un paso no abre.");
  });

  it("al crear con un muro seleccionado: hacia dónde abre, la bisagra o corrediza, y la respuesta lo dice", () => {
    const east: Selection = { kind: "wall", roomId: "cocina", wall: "east" };
    const make = (t: string) => { const w = scene(); const r = runCommand(w, east, t); return { r, o: getRoom(w, "cocina").openings.find((x) => x.id !== "door-east") }; };
    const a = make("puerta de 80 x 205 a 2 m de la izquierda que abra hacia afuera");
    expect(a.r.message).toBe("Puerta de 800 x 2050 mm en el muro este, a 2000 mm de la izquierda. Abre hacia Baño, bisagra a la izquierda mirando desde Cocina.");
    expect(a.o).toMatchObject({ offset: 2000, swing: "out" });
    expect(a.o!.hinge).toBeUndefined();
    const b = make("puerta de 70 x 205 a 10 cm de la derecha con bisagra a la derecha");
    expect(b.r.message).toBe("Puerta de 700 x 2050 mm en el muro este, a 2200 mm de la izquierda. Abre hacia Cocina, bisagra a la derecha mirando desde Cocina.");
    const c = make("puerta corrediza de 90 x 210 a 1,5 m de la izquierda");
    expect(c.r.message).toBe("Puerta de 900 x 2100 mm en el muro este, a 1500 mm de la izquierda. Corrediza, la hoja corre hacia la izquierda mirando desde Cocina.");
    // "que abra hacia la cocina" no pide la cocina de muebles.
    const d = make("puerta de 80 x 205 a 2 m de la izquierda que abra hacia la cocina");
    expect(d.r.message).toBe("Puerta de 800 x 2050 mm en el muro este, a 2000 mm de la izquierda. Abre hacia Cocina, bisagra a la izquierda mirando desde Cocina.");
    // Sin decir nada del lado, la respuesta es la de siempre.
    expect(make("pon una puerta de 80 x 205 a 2 m de la izquierda").r.message).toBe("Puerta de 800 x 2050 mm en el muro este, a 2000 mm de la izquierda.");
    const w = createWorld("Casa");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    expect(runCommand(w, { kind: "wall", roomId: "sala", wall: "north" }, "puerta corrediza de 90 x 210 centrada").message).toBe("Puerta de 900 x 2100 mm en el muro norte, centrada, a 1550 mm de la izquierda. Corrediza, la hoja corre hacia la izquierda mirando desde Sala.");
  });

  it("las frases de mueble con bisagra y puertas no cambian", () => {
    const w = scene();
    const item: Selection = { kind: "item", itemId: "bajo-2" };
    const before = JSON.stringify(getRoom(w, "cocina").openings);
    expect(runCommand(w, item, "1 puerta").message).toBe("Bajo 2: 1 puerta(s).");
    expect(runCommand(w, item, "2 puertas").message).toBe("Bajo 2: 2 puerta(s).");
    expect(runCommand(w, item, "bisagra a la derecha").understood).toBe(false);
    expect(JSON.stringify(getRoom(w, "cocina").openings)).toBe(before);
    // Un mueble con puertas pedido en un muro sigue siendo un mueble.
    const r = runCommand(w, { kind: "wall", roomId: "cocina", wall: "west" }, "armario de 800 x 2000 x 500 con 2 puertas corredizas");
    expect(r.message).toMatch(/^Armario de 800 x 2000 x 500 mm/);
  });
});

describe("openingProblem", () => {
  it("se sale, el muro es más corto, supera el alto o se monta sobre otra abertura de cualquiera de los dos lados", () => {
    const w = scene();
    const door = (wall: WallSide, offset: number, width = 800) => ({ wall, type: "door" as const, offset, width, height: 2050 });
    expect(openingProblem(w, "cocina", door("east", 2000))).toBeUndefined();
    expect(openingProblem(w, "cocina", door("east", 2500))).toBe("Se sale del muro este: iría de 2500 a 3300 mm y el muro mide 3000.");
    expect(openingProblem(w, "cocina", door("east", 0, 3200))).toBe("El muro este mide 3000 mm: no cabe una puerta de 3200.");
    expect(openingProblem(w, "cocina", { ...door("north", 100), height: 2500 })).toBe("Supera el alto de Cocina, que mide 2400 mm.");
    expect(openingProblem(w, "cocina", door("east", 1000))).toBe("Se monta sobre la puerta que va de 500 a 1300 mm en ese muro.");
    // Desde el Baño: la puerta de la Cocina va de 900 a 1700 de su muro oeste.
    expect(openingProblem(w, "bano", door("west", 1400))).toBe("Se monta sobre la puerta que va de 900 a 1700 mm en ese muro (es de Cocina).");
    // addOpening no lo rechaza, como antes (una prueba de navegador de hoy pone una puerta sobre un paso): lo cuida la herramienta del plano.
    expect(addOpening(w, "bano", door("west", 1400)).offset).toBe(1400);
    // Una ventana alta sobre la puerta no se monta: no se cruzan en altura.
    expect(openingProblem(w, "cocina", { wall: "east", type: "window", offset: 500, width: 800, height: 250, sill: 2100 })).toBeUndefined();
    // Pegadas, sin cruzarse, sí.
    expect(openingProblem(w, "cocina", door("east", 1300))).toBeUndefined();
    expect(openingProblem(w, "cocina", { ...door("east", 1300), hinge: "middle" as unknown as DoorHinge })).toBe('La bisagra va a la izquierda (left) o a la derecha (right), no "middle".');
  });
});

describe("puertas: lo que encontró la revisión", () => {
  /** Puerta y Baño de la escena, con un mueble del Baño contra su muro oeste en z 600…1100, justo donde barre la puerta si abre hacia él. */
  it("una puerta que abre hacia la vecina avisa por los muebles de la vecina, no por los de la dueña", () => {
    const w = scene();
    runCommand(w, DOOR, "que abra hacia el baño");
    // Barrido en el Baño: x 4150…4950, z 500…1300. Muro oeste del Baño, medido desde el sur (z 2200): el mueble va de 2200 − 1100 = 1100 a 1600.
    placeCabinet(w, { roomId: "bano", wall: "west", offset: 1100, name: "Mueble lavamanos", params: { width: 500, height: 850, depth: 450, doors: 1 } });
    expect(swingIssues(w)).toEqual([{ level: "warning", code: "door-swing", itemId: "mueble-lavamanos", roomId: "bano", doors: [{ roomId: "cocina", openingId: "door-east" }], message: "Mueble lavamanos queda donde abre la puerta del muro oeste de Baño: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera, hazla corrediza o mueve el mueble." }]);
    // El Bajo 2 de la Cocina, que con la puerta hacia dentro queda en su barrido (el escenario de referencia), ya no avisa: la puerta abre al Baño.
    // Si vuelve a abrir hacia la Cocina, el bajo de la Cocina avisa y el mueble del Baño ya no.
    runCommand(w, DOOR, "que abra hacia adentro");
    expect(swingIssues(w).map((i) => i.itemId)).toEqual(["bajo-2"]);
  });

  it("lo que va por encima de la puerta no quita tramo libre; lo que va por debajo sí", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 3000, depth: 3000, wallThickness: 150 });
    // Puerta del muro oeste en z 200…1000 con la bisagra en z 1000: en la franja de 368 junto al muro norte barre hasta x 491.
    addOpening(w, "cocina", { wall: "west", type: "door", offset: 2000, width: 800, height: 2050 });
    const north = (o: Parameters<typeof freeWallRuns>[2]) => freeWallRuns(w, "cocina", o).filter((r) => r.wall === "north").map((r) => [r.from, r.to]);
    expect(north({ elevation: 1500, height: 700, swingDepth: 368 })).toEqual([[491, 3000]]);
    // Un mueble desde 2100 (la puerta llega a 2050) pasa por encima de la hoja.
    expect(north({ elevation: 2100, height: 300, swingDepth: 368 })).toEqual([[0, 3000]]);
  });

  it("la cocina en L no pone el esquinero donde abre una puerta: prueba la otra esquina o dice por qué", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 1500, depth: 2200 });
    // Puerta del muro oeste en z 1300…2100, bisagra en z 2100: barre x 0…800 junto al muro sur.
    addOpening(w, "cocina", { wall: "west", type: "door", offset: 100, width: 800, height: 2050 });
    expect(() => buildKitchen(w, { roomId: "cocina", wall: "south", corner: { side: "left" } })).toThrow('No se puede armar la cocina en L: en la esquina del muro sur con el muro este, el esquinero quedaría donde abre una puerta. Puedes pedir la cocina en línea: escribe "cocina".');
    const r = runCommand(w, { kind: "wall", roomId: "cocina", wall: "south" }, "cocina en L a la izquierda");
    expect(r).toMatchObject({ ok: false });
    expect(w.items).toEqual([]);
    // Sin esquina pedida, la que sirva o ninguna: nunca un mueble en el barrido.
    runCommand(w, { kind: "wall", roomId: "cocina", wall: "south" }, "cocina en L");
    expect(swingIssues(w)).toEqual([]);
  });

  it("la cocina en L corta el brazo antes del barrido de una puerta lejos de la esquina", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 3000, wallThickness: 150 });
    // Puerta del muro oeste en z 200…1000, bisagra en z 200: barre x 0…800 junto al muro norte.
    addOpening(w, "cocina", { wall: "west", type: "door", offset: 2000, width: 800, height: 2050, hinge: "right" });
    const r = runCommand(w, { kind: "wall", roomId: "cocina", wall: "north" }, "cocina en L a la derecha");
    expect(r.message).toMatch(/^Cocina en L de 3200 y 3000 mm/);
    expect(Math.min(...w.items.filter((i) => i.wall === "north").map((i) => i.offset))).toBe(800);
    expect(swingIssues(w)).toEqual([]);
  });

  it("la nevera de la cocina no queda en un barrido, aunque ya haya otro aparato con el mismo nombre en uno", () => {
    for (const name of ["Nevera", "Refri"]) {
      const w: World = JSON.parse(JSON.stringify(WORLD_5435));
      w.items.find((i) => i.id === "nevera")!.name = name;
      const before = new Set(w.items.map((i) => i.id));
      // La nevera que ya estaba queda en el barrido de una puerta del muro oeste: ese aviso ya existía.
      expect(swingIssues(w).filter((i) => i.itemId === "nevera"), name).toHaveLength(1);
      buildKitchen(w, { roomId: "ropas", wall: "north", appliances: [{ type: "fridge" }, { type: "oven" }] });
      expect(swingIssues(w).filter((i) => i.itemId && !before.has(i.itemId)), name).toEqual([]);
    }
  });

  it("al nombrar la habitación gana la que mejor coincide, no la primera que contiene el nombre", () => {
    const pair = (owner: string, other: string) => {
      const w = createWorld("Casa");
      const a = addRoom(w, { name: owner, width: 3000, depth: 3000, wallThickness: 150 });
      const b = attachRoom(w, { name: other, width: 2000, depth: 3000, to: a.id, side: "east", shift: 0 });
      const o = addOpening(w, a.id, { wall: "east", type: "door", offset: 500, width: 800, height: 2050 });
      return { w, sel: { kind: "opening", roomId: a.id, openingId: o.id } as Selection, o, b };
    };
    for (const [owner, other, phrase, swing] of [
      ["Sala", "Sala de estar", "que abra hacia la sala de estar", "out"],
      ["Baño", "Baño social", "que abra hacia el baño social", "out"],
      ["Alcoba principal", "Alcoba", "que abra hacia la alcoba", "out"],
      ["Sala", "Sala de estar", "que abra hacia la sala", "in"],
      ["Alcoba principal", "Alcoba", "que abra hacia la alcoba principal", "in"],
    ] as const) {
      const { w, sel, o } = pair(owner, other);
      runCommand(w, sel, "que abra hacia afuera");
      if (swing === "out") runCommand(w, sel, "que abra hacia adentro");
      const r = runCommand(w, sel, phrase);
      expect(r.ok, phrase).toBe(true);
      expect(o.swing, `${owner} / ${other}: ${phrase}`).toBe(swing);
    }
    // Si las dos coinciden igual, pregunta y no cambia nada.
    const { w, sel, o } = pair("Cuarto azul", "Cuarto verde");
    expect(runCommand(w, sel, "que abra hacia el cuarto")).toMatchObject({ ok: false, message: 'Esa puerta da a Cuarto azul y a Cuarto verde: di "que abra hacia Cuarto verde" o "que abra hacia Cuarto azul".' });
    expect(o.swing).toBeUndefined();
  });

  it("frases corrientes: hacia fuera, para dentro, que la puerta abra…, bisagra derecha, la bisagra va a la derecha", () => {
    for (const [phrase, side] of [
      ["que abra hacia fuera", { swing: "out" }], ["que abra para fuera", { swing: "out" }], ["ábrela hacia fuera", { swing: "out" }],
      ["que abra hacia dentro", { swing: "in" }], ["abre para dentro", { swing: "in" }],
      ["que la puerta abra para afuera", { swing: "out" }], ["que la puerta abra hacia afuera", { swing: "out" }], ["quiero que abra hacia afuera", { swing: "out" }],
      ["bisagra del lado derecho", { hinge: "right" }], ["bisagra derecha", { hinge: "right" }], ["la bisagra va a la derecha", { hinge: "right" }],
      ["que la bisagra quede a la derecha", { hinge: "right" }], ["hacia fuera con la bisagra a la derecha", { swing: "out", hinge: "right" }],
    ] as const) {
      const w = scene();
      // Para ver "hacia dentro", la puerta empieza abriendo hacia afuera.
      if ((side as { swing?: string }).swing === "in") getRoom(w, "cocina").openings[0].swing = "out";
      const r = runCommand(w, DOOR, phrase);
      expect(r.ok, phrase).toBe(true);
      expect(getRoom(w, "cocina").openings[0], phrase).toMatchObject(side);
    }
    // Al crear desde el muro, como lo hacía el motor de antes, y ahora además abre hacia afuera.
    const w = scene();
    const r = runCommand(w, { kind: "wall", roomId: "cocina", wall: "east" }, "puerta de 80 x 205 a 1 m de la izquierda que abra hacia fuera");
    expect(r.message).toBe("Puerta de 800 x 2050 mm en el muro este, a 1000 mm de la izquierda. Abre hacia Baño, bisagra a la izquierda mirando desde Cocina.");
    expect(getRoom(w, "cocina").openings[1]).toMatchObject({ offset: 1000, swing: "out" });
  });

  it("'hazla corrediza de 90 x 210' hace las dos cosas; si una parte no se puede, no cambia nada", () => {
    for (const phrase of ["hazla corrediza de 90 x 210", "90 x 210 corrediza"]) {
      const w = scene();
      const r = runCommand(w, DOOR, phrase);
      expect(r.message, phrase).toBe('Puerta: 900 x 2100 mm. Puerta del muro este: corrediza, la hoja corre hacia la izquierda mirando desde Cocina. Ojo: a la izquierda solo hay 500 mm de muro y la hoja mide 900. Di "cambia la bisagra" para que corra hacia la derecha.');
      expect(getRoom(w, "cocina").openings[0], phrase).toMatchObject({ width: 900, height: 2100, swing: "slide" });
    }
    const w = scene();
    const before = JSON.stringify(w);
    // 2,5 m de alto no cabe en la Cocina de 2400: ni la medida ni el sentido.
    expect(runCommand(w, DOOR, "que abra hacia afuera de 90 x 250")).toMatchObject({ ok: false });
    expect(JSON.stringify(w)).toBe(before);
    // Lo que sobra y no se entiende tampoco deja nada a medias.
    expect(runCommand(w, DOOR, "corrediza y pintada de azul")).toMatchObject({ ok: false });
    expect(JSON.stringify(w)).toBe(before);
  });
});

const WORLD_5435 = {"version": 1, "name": "Apto 3", "rooms": [{"id": "ropas", "name": "Ropas", "origin": [0, 0], "width": 3000, "depth": 2286, "height": 2600, "wallThickness": {"north": 250, "east": 120, "south": 150, "west": 200}, "openings": [{"wall": "west", "type": "door", "offset": 559, "width": 900, "height": 2050, "sill": 0, "id": "door-west", "hinge": "left", "swing": "out"}, {"wall": "west", "type": "door", "offset": 758, "width": 900, "height": 2050, "sill": 0, "id": "door-west-2", "hinge": "right", "swing": "in"}], "blocks": [{"id": "esquina-cerrada", "name": "Esquina cerrada", "x": 2200, "z": 0, "width": 800, "depth": 700}, {"id": "muro-bajo", "name": "Muro bajo", "x": 1662, "z": 1870, "width": 1200, "depth": 120, "height": 900}], "points": [{"id": "gas-estufa", "name": "Gas · estufa", "kind": "gas", "wall": "north", "offset": 1518, "height": 700}]}, {"id": "dormitorio", "name": "Dormitorio", "origin": [-2700, 0], "width": 2500, "depth": 1891, "height": 2600, "wallThickness": {"north": 100, "east": 0, "south": 90, "west": 100}, "openings": [{"wall": "west", "type": "door", "offset": 991, "width": 700, "height": 2050, "sill": 0, "id": "door-west", "swing": "slide"}], "blocks": [{"id": "muro-bajo", "name": "Muro bajo", "x": 1121, "z": 1043, "width": 1200, "depth": 120, "height": 900}], "points": [{"id": "interruptor", "name": "Interruptor", "kind": "switch", "wall": "south", "offset": 2440, "height": 1100}]}], "items": [{"id": "nevera", "name": "Nevera", "roomId": "ropas", "kind": "appliance", "params": {"width": 700, "height": 1750, "depth": 700}, "appliance": {"type": "fridge"}, "wall": "west", "offset": 714, "elevation": 0}, {"id": "gabinete-400", "name": "Gabinete 400", "roomId": "ropas", "kind": "cabinet", "params": {"width": 400, "height": 900, "depth": 580, "doors": 2}, "wall": "south", "offset": 2019, "elevation": 0}, {"id": "lavadora", "name": "Lavadora", "roomId": "dormitorio", "kind": "appliance", "params": {"width": 600, "height": 850, "depth": 600}, "appliance": {"type": "washer"}, "wall": "south", "offset": 1723, "elevation": 0}, {"id": "gabinete-600", "name": "Gabinete 600", "roomId": "dormitorio", "kind": "cabinet", "params": {"width": 600, "height": 700, "depth": 350, "doors": 2}, "wall": "west", "offset": 0, "elevation": 1500}, {"id": "gabinete-600-2", "name": "Gabinete 600", "roomId": "dormitorio", "kind": "cabinet", "params": {"width": 600, "height": 900, "depth": 580, "doors": 2}, "wall": "north", "offset": 339, "elevation": 0}]} as unknown as World;
