import { describe, expect, it } from "vitest";
import { salaBano } from "./plan-fixtures.js";
import {
  addBlock, addCutout, addInnerWall, addOpening, buildPlan, checkWorld, createWorld, cutoutProblem, defaultFloorSpec, describePlan, describeWorld, exportGltf, freePerimeter,
  getRoom, innerWallProblem, outlinePieces, placeCabinet, planFloor, planSvg, roomOutline, roomShape, runCommand,
  blockHandles, blockMoveTarget, blockResizeTarget, cutoutDraft, innerWallDraft, roomAt, snapRoomMove,
  type Block, type Room, type World,
} from "../src/index.js";

const sala = (w: World) => getRoom(w, "sala");
const freeArea = (r: Room) => buildPlanRoom(r).areaM2;
function buildPlanRoom(r: Room) { const w = createWorld("x"); w.rooms.push(r); return buildPlan(w).rooms[0]; }

describe("recintos: escenario de referencia", () => {
  it("L en la esquina noreste de 2000 x 1500: taparía la puerta del muro este (z 500…1300 cae en 0…1500) y no se crea", () => {
    const w = salaBano(), before = JSON.stringify(w);
    expect(cutoutProblem(w, "sala", { x: 3000, z: 0, width: 2000, depth: 1500 })).toBe("El recorte taparía la puerta del muro este. Muévela o quítala primero.");
    expect(() => addCutout(w, "sala", { x: 3000, z: 0, width: 2000, depth: 1500 })).toThrow("taparía la puerta del muro este");
    expect(JSON.stringify(w)).toBe(before);
  });

  it("L en la esquina noroeste: forma L, contorno de 6 vértices, 17 m² libres y perímetro de 18 m (el de la caja)", () => {
    const w = salaBano();
    expect(cutoutProblem(w, "sala", { x: 0, z: 0, width: 2000, depth: 1500 })).toBeUndefined();
    const b = addCutout(w, "sala", { x: 0, z: 0, width: 2000, depth: 1500 });
    expect(b).toEqual({ id: "recorte", name: "Recorte", x: 0, z: 0, width: 2000, depth: 1500 });
    expect(roomShape(sala(w))).toBe("L");
    // 5000 x 4000 = 20 m² menos 2000 x 1500 = 3 m²: 17 m². El contorno de una L mide lo mismo que su caja: 2 x (5000 + 4000) = 18000.
    const o = roomOutline(sala(w));
    expect(o).toEqual({ points: [[2000, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 1500], [2000, 1500]], area: 17_000_000, perimeter: 18000, pieces: 1 });
    expect(o.perimeter).toBe(freePerimeter(sala(w)));
    const plan = buildPlan(w), room = plan.rooms[0];
    expect([room.areaM2, room.perimeter, room.shape, room.outline]).toEqual([17, 18000, "L", [o.points]]);
    // Las dos caras de la L llevan cota, por el lado del piso: la sur (x 0…2000 en z 1500) y la este (z 0…1500 en x 2000).
    expect(plan.dims.filter((d) => d.blockId === "recorte").map((d) => [d.wall, d.value, d.inside])).toEqual([["east", 1500, true], ["south", 2000, true]]);
    expect(plan.blocks.find((x) => x.id === "recorte")).toMatchObject({ cutout: true, low: false });
    const svg = planSvg(w);
    expect(svg).toContain('data-shape="L"');
    expect(svg).toContain('<path d="M2000 0L5000 0L5000 4000L0 4000L0 1500L2000 1500Z"/>');
    expect(svg).toContain('data-block="recorte"');
    expect(describePlan(w).split("\n")[1]).toBe("Sala: en L, 5,00 x 4,00 m por fuera del recorte, 17,00 m² libres, perímetro 18,00 m; 1 puerta; da al este con Baño por el muro este.");
    expect(describeWorld(w)).toContain("## Sala (id: sala) · 5000 x 4000 x 2400 alto · 20,0 m²\nForma: en L por Recorte (id: recorte); las medidas de arriba son por fuera del recorte.\n- muro norte");
    // El Baño y el Estudio siguen rectangulares: ni forma ni contorno.
    expect(plan.rooms.slice(1).map((r) => [r.shape, r.outline])).toEqual([[undefined, undefined], [undefined, undefined]]);
  });

  it("U: recorte de 2000 x 1000 al centro del muro norte, x 1500…3500; 18 m² y perímetro de 20 m", () => {
    const w = salaBano();
    const r = runCommand(w, { kind: "room", roomId: "sala" }, "recorte de 2 x 1 al centro del muro norte");
    expect(r).toMatchObject({ ok: true, select: { kind: "block", roomId: "sala", blockId: "recorte" } });
    expect(r.message).toBe("Recorte de 2000 x 1000 mm en el muro norte, de 1500 a 3500 mm desde su izquierda. Sala queda en U, con 18,0 m² de piso.");
    expect(sala(w).blocks).toEqual([{ id: "recorte", name: "Recorte", x: 1500, z: 0, width: 2000, depth: 1000 }]);
    expect(roomShape(sala(w))).toBe("U");
    // 18000 de la caja más los dos lados de 1000 que entran.
    expect(roomOutline(sala(w))).toEqual({ points: [[0, 0], [1500, 0], [1500, 1000], [3500, 1000], [3500, 0], [5000, 0], [5000, 4000], [0, 4000]], area: 18_000_000, perimeter: 20000, pieces: 1 });
    expect(freeArea(sala(w))).toBe(18);
    // Las tres caras libres llevan cota: oeste (1000), este (1000) y sur (2000).
    expect(buildPlan(w).dims.filter((d) => d.blockId).map((d) => [d.wall, d.value])).toEqual([["east", 1000], ["south", 2000], ["west", 1000]]);
  });

  it("T: las esquinas noroeste y noreste de 1500 x 1500 no (la noreste tapa la puerta); las suroeste y sureste sí, aunque la sureste pisa el bajo", () => {
    const w = salaBano();
    expect(cutoutProblem(w, "sala", { x: 0, z: 0, width: 1500, depth: 1500 })).toBeUndefined();
    expect(cutoutProblem(w, "sala", { x: 3500, z: 0, width: 1500, depth: 1500 })).toBe("El recorte taparía la puerta del muro este. Muévela o quítala primero.");
    addCutout(w, "sala", { x: 0, z: 2500, width: 1500, depth: 1500 });
    // La sureste cubre el muro este de z 2500 a 4000: la puerta (500…1300) queda libre.
    addCutout(w, "sala", { x: 3500, z: 2500, width: 1500, depth: 1500 });
    expect(roomShape(sala(w))).toBe("T");
    expect(roomOutline(sala(w))).toEqual({ points: [[0, 0], [5000, 0], [5000, 2500], [3500, 2500], [3500, 4000], [1500, 4000], [1500, 2500], [0, 2500]], area: 15_500_000, perimeter: 18000, pieces: 1 });
    // Un recorte no revisa los muebles, como cualquier macizo: el bajo (x 3200…4200, z 3400…4000) queda dentro y checkWorld lo dice.
    expect(checkWorld(w).filter((i) => i.code === "hits-block").map((i) => i.message)).toEqual(["Bajo se mete en Recorte en Sala."]);
    expect(describePlan(w).split("\n")[1]).toBe("Sala: en T, 5,00 x 4,00 m por fuera de los recortes, 15,50 m² libres, perímetro 18,00 m; 1 puerta; da al este con Baño por el muro este.");
  });

  it("muro interior: vertical de 2000 desde el muro norte a 1500 del muro oeste, x 1500…1600; el piso baja 0,2 m² y la forma no cambia", () => {
    const w = salaBano();
    const r = runCommand(w, { kind: "room", roomId: "sala" }, "muro interior de 2 m desde el muro norte a 1,5 m del muro oeste");
    expect(r.message).toBe("Muro interior de 2000 mm de largo y 100 de grosor, de norte a sur, desde el muro norte, a 1500 mm del muro oeste y 3400 del muro este. Sala queda con 19,8 m² de piso.");
    expect(sala(w).blocks).toEqual([{ id: "muro-interior", name: "Muro interior", x: 1500, z: 0, width: 100, depth: 2000, kind: "wall" }]);
    expect(roomShape(sala(w))).toBe("rectangular");
    // El piso descuenta sus 100 x 2000.
    expect(planFloor(sala(w), defaultFloorSpec()).areaM2).toBeCloseTo(19.8, 6);
    expect(freeArea(sala(w))).toBe(19.8);
    // El contorno da la vuelta al muro: 18000 + 2 x 2000.
    expect(roomOutline(sala(w))).toMatchObject({ perimeter: 22000, pieces: 1 });
    expect(freePerimeter(sala(w))).toBe(22000);
    // Se dibuja como muro y estorba: un mueble encima choca con él.
    const plan = buildPlan(w);
    expect(plan.blocks[0]).toMatchObject({ partition: true, low: false });
    expect(plan.blocks[0].cutout).toBeUndefined();
    expect(planSvg(w)).toContain('class="plan-block plan-partition"');
    placeCabinet(w, { roomId: "sala", wall: "north", offset: 1200, name: "Mesa", params: { width: 800, height: 750, depth: 600 } });
    expect(checkWorld(w).some((i) => i.code === "hits-block" && /Mesa se mete en Muro interior/.test(i.message))).toBe(true);
    expect(describeWorld(w)).toContain("- Muro interior (id: muro-interior): muro interior de 2000 de largo y 100 de grosor, de norte a sur, hasta el techo, x 1500–1600, z 0–2000");
    expect(JSON.parse(exportGltf(w)).nodes.find((n: { name: string }) => n.name === "Muro interior").extras.handy).toMatchObject({ block: "muro-interior", kind: "wall" });
  });
});

describe("recintos: casos raros", () => {
  it("un recorte que parte la habitación en dos no se crea; un muro interior de muro a muro sí, con aviso, y el contorno es el pedazo mayor", () => {
    const w = salaBano();
    // De muro oeste a muro este, de z 2000 a 2500: deja un pedazo al norte y otro al sur.
    expect(cutoutProblem(w, "sala", { x: 0, z: 2000, width: 5000, depth: 500 })).toBe("Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones.");
    const r = runCommand(w, { kind: "room", roomId: "sala" }, "tabique de muro a muro a 2 m del muro oeste");
    expect(r.ok).toBe(true);
    expect(r.message).toContain("Este muro parte Sala en dos. Si son dos cuartos, conviene dibujarlos como dos habitaciones para que cada uno tenga sus puertas y su piso.");
    expect(sala(w).blocks).toEqual([{ id: "muro-interior", name: "Muro interior", x: 2000, z: 0, width: 100, depth: 4000, kind: "wall" }]);
    // Al oeste quedan 2000 x 4000 y al este 2900 x 4000: el contorno es el del este.
    const o = roomOutline(sala(w));
    expect(o).toEqual({ points: [[2100, 0], [5000, 0], [5000, 4000], [2100, 4000]], area: 11_600_000, perimeter: 13800, pieces: 2, note: "Sala queda partida en 2 pedazos; el contorno es el del más grande." });
    // El plano dibuja los dos pedazos y la etiqueta va en el mayor.
    const room = buildPlan(w).rooms[0];
    expect(room.outline?.length).toBe(2);
    expect(room.label.at[0]).toBeGreaterThan(2100);
    expect(describeWorld(w)).not.toContain("Forma:");
    // Ya partida, un recorte en otro sitio no la parte más: sí cabe.
    expect(cutoutProblem(w, "sala", { x: 0, z: 0, width: 1000, depth: 1000 })).toBeUndefined();
  });

  it("un recorte va pegado a un muro; lo que no cabe dice por qué", () => {
    const w = salaBano();
    expect(cutoutProblem(w, "sala", { x: 1000, z: 1000, width: 500, depth: 500 })).toBe("Un recorte va pegado a un muro. Para una columna suelta, dilo con palabras.");
    expect(cutoutProblem(w, "sala", { x: 0, z: 0, width: 40, depth: 500 })).toBe("Un macizo debe medir al menos 50 mm por lado.");
    expect(cutoutProblem(w, "sala", { x: 4000, z: 2000, width: 1500, depth: 500 })).toMatch(/^No cabe: el recorte iría de 4000 a 5500 mm/);
    expect(cutoutProblem(w, "sala", { x: 0, z: 0, width: 5000, depth: 2500 })).toBe("El recorte ocuparía más de la mitad de Sala. Si la habitación es más pequeña, cambia sus medidas.");
    addBlock(w, "sala", { name: "Columna", x: 0, z: 2000, width: 300, depth: 300 });
    expect(cutoutProblem(w, "sala", { x: 0, z: 1800, width: 1000, depth: 1000 })).toBe("El recorte se cruza con Columna.");
    // La puerta de la vecina, guardada en el Baño, en el muro compartido: también se ve tapada.
    const v = salaBano();
    v.rooms[0].openings = [];
    addOpening(v, "bano", { wall: "west", type: "door", offset: 200, width: 700, height: 2050 });
    // Mirando al oeste desde el Baño, la izquierda es el sur: de z 2200 − 900 = 1300 a 2000.
    expect(cutoutProblem(v, "sala", { x: 3000, z: 1000, width: 2000, depth: 500 })).toBe("El recorte taparía la puerta del muro este (es de Baño). Muévela o quítala primero.");
    expect(innerWallProblem(v, "sala", { x: 3000, z: 1500, length: 2000, along: "x" })).toBe("El muro interior taparía la puerta del muro este (es de Baño). Muévela o quítala primero.");
  });

  it("muros interiores: más cortos que 300, encima de otro macizo o tapando una puerta no; se mueven, se alargan, se engruesan y se quitan", () => {
    const w = salaBano();
    expect(innerWallProblem(w, "sala", { x: 1000, z: 1000, length: 250, along: "x" })).toBe("Un muro interior mide al menos 300 mm de largo; este mediría 250.");
    expect(innerWallProblem(w, "sala", { x: 3000, z: 800, length: 2000, along: "x" })).toBe("El muro interior taparía la puerta del muro este. Muévela o quítala primero.");
    addBlock(w, "sala", { name: "Columna", x: 1500, z: 1500, width: 300, depth: 300 });
    expect(innerWallProblem(w, "sala", { x: 1000, z: 1600, length: 2000, along: "x" })).toBe("El muro interior se cruza con Columna.");
    expect(() => addInnerWall(w, "sala", { x: 1000, z: 1600, length: 2000, along: "x" })).toThrow("se cruza con Columna");
    runCommand(w, { kind: "room", roomId: "sala" }, "tabique de 2,4 m a 1 m del muro sur desde el muro este");
    // Horizontal, desde la cara este (x 2600…5000), con su cara sur a 1000 del muro sur (z 2900…3000).
    const sel = { kind: "block", roomId: "sala", blockId: "muro-interior" } as const;
    expect(getRoom(w, "sala").blocks![1]).toEqual({ id: "muro-interior", name: "Muro interior", x: 2600, z: 2900, width: 2400, depth: 100, kind: "wall" });
    expect(runCommand(w, sel, "muévelo 20 cm al oeste").message).toBe("Muro interior: a 2400 mm del muro oeste y 2900 mm del muro norte (quedan 200 al este y 1000 al sur).");
    expect(runCommand(w, sel, "largo 2,5 m").message).toBe("Muro interior: 2500 mm de largo y 100 de grosor, a 2400 mm del muro oeste y 2900 mm del muro norte (quedan 100 al este y 1000 al sur).");
    expect(runCommand(w, sel, "grosor 15 cm").message).toBe("Muro interior: 2500 mm de largo y 150 de grosor, a 2400 mm del muro oeste y 2900 mm del muro norte (quedan 100 al este y 950 al sur).");
    expect(runCommand(w, sel, "quítalo")).toMatchObject({ ok: true, select: { kind: "room", roomId: "sala" } });
    expect(getRoom(w, "sala").blocks!.map((b) => b.id)).toEqual(["columna"]);
  });

  it("un muro interior pegado a un extremo crece desde el otro", () => {
    const w = salaBano();
    addInnerWall(w, "sala", { x: 1000, z: 2500, length: 1500, along: "z" });
    // Toca el muro sur (2500 + 1500 = 4000) y no el norte: al alargarlo sigue pegado al sur.
    runCommand(w, { kind: "block", roomId: "sala", blockId: "muro-interior" }, "largo 2 m");
    expect(sala(w).blocks![0]).toMatchObject({ z: 2000, depth: 2000 });
  });
});

describe("recintos: forma", () => {
  const room = (blocks: Block[]): Room => ({ id: "r", name: "R", origin: [0, 0], width: 5000, depth: 4000, height: 2400, wallThickness: { north: 150, east: 150, south: 150, west: 150 }, openings: [], blocks });
  const b = (x: number, z: number, width: number, depth: number, more: Partial<Block> = {}): Block => ({ id: `b${x}-${z}`, name: "B", x, z, width, depth, ...more });

  it("solo cuentan los recortes: macizos a toda altura pegados a un muro que no son muros interiores", () => {
    expect(roomShape(room([]))).toBe("rectangular");
    expect(roomShape(room([b(2000, 1500, 300, 300)]))).toBe("rectangular");
    expect(roomShape(room([b(2000, 0, 1500, 120, { height: 900 })]))).toBe("rectangular");
    expect(roomShape(room([b(2000, 0, 100, 2000, { kind: "wall" })]))).toBe("rectangular");
    expect(roomShape(room([b(2000, 0, 300, 300, { height: 2400 })]))).toBe("U");
    expect(roomShape(room([b(0, 0, 1000, 1000)]))).toBe("L");
    expect(roomShape(room([b(4000, 3000, 1000, 1000)]))).toBe("L");
    expect(roomShape(room([b(0, 0, 1000, 1000), b(4000, 0, 1000, 1000)]))).toBe("T");
    expect(roomShape(room([b(0, 0, 1000, 1000), b(0, 3000, 1000, 1000)]))).toBe("T");
    expect(roomShape(room([b(0, 0, 1000, 1000), b(4000, 3000, 1000, 1000)]))).toBe("otra");
    expect(roomShape(room([b(0, 0, 1000, 1000), b(2000, 0, 1000, 1000)]))).toBe("otra");
    expect(roomShape(room([b(0, 0, 5000, 1000)]))).toBe("otra");
    expect(roomShape(room([b(0, 0, 1000, 1000), b(2000, 1500, 300, 300)]))).toBe("L");
  });

  it("el contorno: sentido horario, sin vértices repetidos ni en medio de un lado, y su perímetro es el de freePerimeter", () => {
    const r = room([b(0, 0, 1000, 1000), b(1000, 0, 1000, 500), b(2400, 1800, 300, 300)]);
    const o = roomOutline(r);
    // El macizo de 1000 x 500 se une al de la esquina: la L tiene un escalón. La columna suelta es un hueco y no cuenta.
    expect(o.points).toEqual([[2000, 0], [5000, 0], [5000, 4000], [0, 4000], [0, 1000], [1000, 1000], [1000, 500], [2000, 500]]);
    expect(o.perimeter).toBe(freePerimeter(r));
    expect(o.area - 300 * 300).toBe(5000 * 4000 - 1_000_000 - 500_000 - 90_000);
    const signed = o.points.reduce((a, [x, z], i) => { const [x2, z2] = o.points[(i + 1) % o.points.length]; return a + x * z2 - x2 * z; }, 0) / 2;
    expect(signed).toBe(o.area);
    expect(outlinePieces(room([])).map((p) => p.points)).toEqual([[[0, 0], [5000, 0], [5000, 4000], [0, 4000]]]);
  });

  it("una casa vieja con una esquina cerrada se describe en L; sin macizos, igual que siempre", () => {
    const w = salaBano();
    const plain = describeWorld(w);
    expect(plain).not.toContain("Forma:");
    runCommand(w, { kind: "room", roomId: "sala" }, "recorta la esquina noroeste 2 x 1,5 m");
    expect(describeWorld(w)).toContain("Forma: en L por Esquina cerrada (id: esquina-cerrada); las medidas de arriba son por fuera del recorte.");
    expect(describePlan(w)).toContain("Sala: en L, 5,00 x 4,00 m por fuera del recorte");
  });

  it("addCutout y cutoutProblem dicen lo mismo, y addInnerWall e innerWallProblem también, en una rejilla de rectángulos", () => {
    let checked = 0;
    for (let x = 0; x <= 4500; x += 750) for (let z = 0; z <= 3500; z += 700) for (const [width, depth] of [[500, 500], [2000, 1500], [100, 2500], [3000, 300]]) {
      const w = salaBano();
      addBlock(w, "sala", { name: "Columna", x: 2200, z: 1700, width: 300, depth: 300 });
      const rect = { x, z, width, depth };
      const problem = cutoutProblem(w, "sala", rect);
      let made = true;
      try { addCutout(w, "sala", rect); } catch (e) { made = false; expect((e as Error).message).toBe(problem); }
      expect(made).toBe(!problem);
      const wall = { x, z, length: width, along: "x" as const };
      const p2 = innerWallProblem(w, "sala", wall);
      let made2 = true;
      try { addInnerWall(w, "sala", wall); } catch (e) { made2 = false; expect((e as Error).message).toBe(p2); }
      expect(made2).toBe(!p2);
      checked++;
    }
    expect(checked).toBe(7 * 6 * 4);
  });
});

describe("recintos: órdenes", () => {
  const W = { kind: "world" } as const;
  it("habitaciones en L, U y T desde cero, con sus medidas de ancho por fondo", () => {
    const cases: [string, string, Partial<Block>[]][] = [
      ["habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5", "Habitación 4: 5000 x 4000 x 2400 mm. Queda en L, con un recorte de 2000 x 1500 mm en la esquina noreste.", [{ x: 3000, z: 0, width: 2000, depth: 1500 }]],
      ["sala en L de 5 x 4, recorte de 2 x 1,5 en la esquina noreste", "Sala 2: 5000 x 4000 x 2400 mm. Queda en L, con un recorte de 2000 x 1500 mm en la esquina noreste.", [{ x: 3000, z: 0, width: 2000, depth: 1500 }]],
      ["habitación en U de 5 x 4 con un recorte de 2 x 1 al centro del muro norte", "Habitación 4: 5000 x 4000 x 2400 mm. Queda en U, con un recorte de 2000 x 1000 mm en el muro norte, de 1500 a 3500 mm desde su izquierda.", [{ x: 1500, z: 0, width: 2000, depth: 1000 }]],
      ["habitación en T de 6 x 4 sin las esquinas suroeste y sureste de 2 x 1,5", "Habitación 4: 6000 x 4000 x 2400 mm. Queda en T, con dos recortes de 2000 x 1500 mm en las esquinas suroeste y sureste.", [{ x: 0, z: 2500, width: 2000, depth: 1500 }, { x: 4000, z: 2500, width: 2000, depth: 1500 }]],
      // Pegado al muro este: el primer número sigue siendo de oeste a este (lo que entra) y el segundo, a lo largo del muro.
      ["habitación en U de 5 x 4 con un recorte de 1 x 2 al centro del muro este", "Habitación 4: 5000 x 4000 x 2400 mm. Queda en U, con un recorte de 1000 x 2000 mm en el muro este, de 1000 a 3000 mm desde su izquierda.", [{ x: 4000, z: 1000, width: 1000, depth: 2000 }]],
    ];
    for (const [text, message, blocks] of cases) {
      const w = salaBano();
      if (text.startsWith("sala")) getRoom(w, "sala").name = "Sala 1";
      const r = runCommand(w, W, text);
      expect(r.message, text).toBe(text.startsWith("sala") ? message.replace("Sala 2", "Sala") : message);
      expect(w.rooms[3].blocks!.map(({ x, z, width, depth }) => ({ x, z, width, depth })), text).toEqual(blocks);
    }
  });

  it("lo que falta se pregunta con un ejemplo; lo que no cabe no crea nada", () => {
    const w = salaBano(), before = JSON.stringify(w);
    expect(runCommand(w, W, "habitación en L de 5 x 4").message).toBe('Dime qué esquina se recorta y de qué tamaño: "habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5".');
    expect(runCommand(w, W, "habitación en U de 5 x 4").message).toBe('Dime en qué muro va el recorte y de qué tamaño: "habitación en U de 5 x 4 con un recorte de 2 x 1 al centro del muro norte".');
    expect(runCommand(w, W, "habitación en T de 6 x 4").message).toBe('Dime las dos esquinas de un mismo muro que se recortan y de qué tamaño: "habitación en T de 6 x 4 sin las esquinas suroeste y sureste de 2 x 1,5".');
    expect(runCommand(w, W, "sala en L de 5 x 4 sin la esquina noreste").message).toBe('Dime el tamaño del recorte, ancho (de oeste a este) por fondo (de norte a sur): "habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5".');
    expect(runCommand(w, W, "habitación en L de 3 x 2 sin la esquina noreste de 3 x 2").message).toBe("No creé la habitación: el recorte ocuparía más de la mitad de Habitación 4. Si la habitación es más pequeña, cambia sus medidas.");
    expect(JSON.stringify(w)).toBe(before);
    expect(runCommand(w, W, "habitación en T de 6 x 4 sin la esquina noreste de 2 x 1,5").message).toContain("Ojo: pediste en T y queda en L.");
    // "cocina en L" sin recorte es la cocina de muebles: la habitación se crea como siempre.
    expect(runCommand(w, W, "cocina en L de 3 x 2,4").message).toBe("Cocina: 3000 x 2400 x 2400 mm.");
  });

  it("con la habitación seleccionada: recorte en un muro a una distancia, y las de siempre siguen igual", () => {
    const w = salaBano();
    const r = runCommand(w, { kind: "room", roomId: "sala" }, "recorte de 1,5 x 1 en el muro sur a 1 m de la izquierda");
    // Mirando al sur desde dentro, la izquierda es el este: de 5000 − 1000 − 1500 = 2500 a 4000.
    expect(r.message).toBe("Recorte de 1500 x 1000 mm en el muro sur, de 1000 a 2500 mm desde su izquierda. Sala queda en U, con 18,5 m² de piso.");
    expect(sala(w).blocks![0]).toMatchObject({ x: 2500, z: 3000, width: 1500, depth: 1000 });
    expect(runCommand(w, { kind: "room", roomId: "sala" }, "recorta la esquina noroeste 1 x 1 m").message).toBe("Esquina cerrada de 1000 x 1000 mm, hasta el techo, a 0 mm del muro oeste y 0 mm del muro norte (quedan 4000 al este y 3000 al sur). Sala queda con 17,5 m² de piso.");
    // En el muro este a 50 cm de la izquierda (el norte): z 500…1500, encima de la puerta (500…1300).
    expect(runCommand(w, { kind: "room", roomId: "sala" }, "recorte de 1 x 1 en el muro este a 50 cm de la izquierda").message).toBe("El recorte taparía la puerta del muro este. Muévela o quítala primero.");
    expect(runCommand(w, { kind: "room", roomId: "sala" }, "recorte de 1 x 1 al centro del muro este").message).toBe("Recorte de 1000 x 1000 mm en el muro este, de 1500 a 2500 mm desde su izquierda. Sala queda con recortes y 16,5 m² de piso.");
    // Con la habitación seleccionada, la frase de crear una en U recorta la seleccionada con las medidas del recorte.
    const v = salaBano();
    expect(runCommand(v, { kind: "room", roomId: "sala" }, "habitación en U de 5 x 4 con un recorte de 2 x 1 al centro del muro norte").message).toBe("Recorte de 2000 x 1000 mm en el muro norte, de 1500 a 3500 mm desde su izquierda. Sala queda en U, con 18,0 m² de piso.");
  });
});

describe("recintos: ayudas del plano", () => {
  it("Recorte: con imán a las caras de la habitación; lejos de los muros, rojo; dice la forma que queda", () => {
    const w = salaBano();
    // De (15, 3010) a (2003, 3990): se pega al muro oeste (x 0) y al sur (z 4000) a 40 mm o menos; lo demás va cada 10 mm.
    expect(cutoutDraft(w, "sala", { x: 15, z: 3010 }, { x: 2003, z: 3990 })).toEqual({ roomId: "sala", rect: { x: 0, z: 3010, width: 2000, depth: 990 }, shape: "L" });
    expect(cutoutDraft(w, "sala", { x: 1000, z: 1000 }, { x: 2000, z: 2000 }).problem).toBe("Un recorte va pegado a un muro. Para una columna suelta, dilo con palabras.");
    // En otra habitación, sus coordenadas: el Estudio empieza en x 8000.
    expect(cutoutDraft(w, "estudio", { x: 9000, z: -20 }, { x: 10000, z: 800 }).rect).toEqual({ x: 1000, z: 0, width: 1000, depth: 800 });
    expect(roomAt(w, 9000, 100)?.id).toBe("estudio");
    expect(roomAt(w, 5100, 100)).toBeUndefined();
  });

  it("Muro: horizontal o vertical según el arrastre, los extremos se pegan a los muros y dice si parte la habitación", () => {
    const w = salaBano();
    const d = innerWallDraft(w, "sala", { x: 1550, z: 25 }, { x: 1600, z: 2000 });
    expect(d).toEqual({ roomId: "sala", wall: { x: 1500, z: 0, length: 2000, along: "z", thickness: 100 }, rect: { x: 1500, z: 0, width: 100, depth: 2000 }, splits: false });
    const across = innerWallDraft(w, "sala", { x: 30, z: 2600 }, { x: 4980, z: 2650 });
    expect(across).toMatchObject({ wall: { x: 0, z: 2550, length: 5000, along: "x" }, splits: true });
    expect(innerWallDraft(w, "sala", { x: 1000, z: 1000 }, { x: 1200, z: 1050 }).problem).toBe("Un muro interior mide al menos 300 mm de largo; este mediría 200.");
  });

  it("arrastrar un macizo: un recorte sigue pegado a su muro y no pasa sobre la puerta; uno suelto va cada 10 mm con imán", () => {
    const w = salaBano();
    addCutout(w, "sala", { x: 0, z: 0, width: 2000, depth: 1000 });
    // Hacia el sureste: no se despega del muro norte, solo corre a lo largo (y no del oeste: también lo tocaba).
    expect(blockMoveTarget(w, "sala", "recorte", 1234, 800)).toEqual({ x: 0, z: 0 });
    const v = salaBano();
    addCutout(v, "sala", { x: 1000, z: 0, width: 1500, depth: 1000 });
    expect(blockMoveTarget(v, "sala", "recorte", 2003, 600)).toEqual({ x: 2000, z: 0 });
    // Contra el muro este la puerta (z 500…1300) no deja: se queda pegado al muro este pero en lo más que cabe es su lugar de antes en línea recta.
    const e = salaBano();
    addCutout(e, "sala", { x: 4000, z: 2000, width: 1000, depth: 1000 });
    const r = blockMoveTarget(e, "sala", "recorte", 4000, 400, { from: { x: 4000, z: 2000 } });
    expect(r).toEqual({ x: 4000, z: 1300, problem: "Recorte taparía la puerta del muro este. Muévela o quítala primero." });
    // Una columna suelta: cada 10 mm y con imán a las caras de los muros.
    addBlock(e, "sala", { name: "Columna", x: 2000, z: 2000, width: 300, depth: 300 });
    expect(blockMoveTarget(e, "sala", "columna", 2104, 2996)).toEqual({ x: 2100, z: 3000 });
    expect(blockMoveTarget(e, "sala", "columna", 4690, 3200)).toEqual({ x: 4700, z: 3200 });
    // Contra el recorte (x 4000…5000, z 2000…3000) se queda en lo último que cupo, pegada a él.
    expect(blockMoveTarget(e, "sala", "columna", 3900, 2000, { from: { x: 2000, z: 2000 } })).toEqual({ x: 3700, z: 2000, problem: "Columna se cruza con Recorte." });
  });

  it("tiradores: estiran un lado con imán y al menos 50 mm; un lado pegado a un muro no tiene tirador; en un muro interior, solo sus extremos", () => {
    const w = salaBano();
    addCutout(w, "sala", { x: 1000, z: 0, width: 1500, depth: 1000 });
    expect(blockHandles(getRoom(w, "sala"), getRoom(w, "sala").blocks![0])).toEqual(["east", "south", "west"]);
    expect(blockResizeTarget(w, "sala", "recorte", "south", 1503)).toEqual({ rect: { x: 1000, z: 0, width: 1500, depth: 1500 } });
    expect(blockResizeTarget(w, "sala", "recorte", "east", 1010)).toEqual({ rect: { x: 1000, z: 0, width: 50, depth: 1000 } });
    // Contra otro macizo no: se queda en lo más que cabe, pegado a él.
    addBlock(w, "sala", { name: "Columna", x: 3000, z: 200, width: 300, depth: 300 });
    expect(blockResizeTarget(w, "sala", "recorte", "east", 4500)).toEqual({ rect: { x: 1000, z: 0, width: 2000, depth: 1000 }, problem: "Recorte se cruza con Columna." });
    addInnerWall(w, "sala", { x: 3000, z: 1500, length: 1500, along: "x" });
    expect(blockHandles(getRoom(w, "sala"), getRoom(w, "sala").blocks![2])).toEqual(["east", "west"]);
  });

  it("trasladar con imán: la huella se pega a las caras exteriores de las otras habitaciones", () => {
    const w = salaBano();
    // El Estudio (huella desde x 7850) hacia el Baño (huella hasta 6800): a 1030 lo pega a 1050.
    expect(snapRoomMove(w, ["estudio"], -1030, 3)).toEqual({ dx: -1050, dz: 0, guideX: 6800, guideZ: -150 });
    // Sin cara cerca en x: cada 10 mm. En z ya está alineada con las otras (z −150) y la guía lo muestra.
    expect(snapRoomMove(w, ["estudio"], -503, 0)).toEqual({ dx: -500, dz: 0, guideZ: -150 });
  });
});
