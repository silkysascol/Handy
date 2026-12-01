import { describe, expect, it } from "vitest";
import {
  addBlock, addOpening, addPoint, addRoom, attachRoom, buildKitchen, buildPlan, createWorld, describePlan, freePerimeter, planSvg, runCommand, setSite,
  type Plan, type PlanRect, type Selection, type World,
} from "../src/index.js";
import { reference } from "./plan-fixtures.js";

const inside = (r: PlanRect, x: number, z: number) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;

/** Cada cara interior, mirada 1 mm hacia afuera, tiene muro o un hueco de abertura; y cada esquina también. Las bandas no se pisan. */
function assertClosed(plan: Plan, world: World): void {
  const solid = plan.walls.flatMap((w) => w.rects), holes = plan.openings.map((o) => o.rect);
  // Un punto justo en el borde entre una banda y un hueco cuenta como cubierto.
  const touches = (r: PlanRect, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;
  const covered = (x: number, z: number) => solid.some((r) => touches(r, x, z)) || holes.some((r) => touches(r, x, z));
  for (const room of world.rooms) {
    const [ox, oz] = room.origin, W = room.width, D = room.depth;
    for (let u = 1; u < W; u += 7) { expect(covered(ox + u, oz - 1), `${room.id} norte ${u}`).toBe(true); expect(covered(ox + u, oz + D + 1), `${room.id} sur ${u}`).toBe(true); }
    for (let u = 1; u < D; u += 7) { expect(covered(ox - 1, oz + u), `${room.id} oeste ${u}`).toBe(true); expect(covered(ox + W + 1, oz + u), `${room.id} este ${u}`).toBe(true); }
    for (const [x, z] of [[ox - 1, oz - 1], [ox + W + 1, oz - 1], [ox - 1, oz + D + 1], [ox + W + 1, oz + D + 1]]) expect(covered(x, z), `${room.id} esquina ${x},${z}`).toBe(true);
  }
  const bands = plan.walls.map((w) => w.band);
  for (let a = 0; a < bands.length; a++) for (let b = a + 1; b < bands.length; b++) {
    const over = Math.max(0, Math.min(bands[a].x1, bands[b].x1) - Math.max(bands[a].x0, bands[b].x0)) * Math.max(0, Math.min(bands[a].z1, bands[b].z1) - Math.max(bands[a].z0, bands[b].z0));
    expect(over, `${plan.walls[a].roomId} ${plan.walls[a].wall} y ${plan.walls[b].roomId} ${plan.walls[b].wall}`).toBe(0);
  }
}

/** Las selecciones de un SVG del plano, tal como las lee el visor. */
function selections(svg: string): Selection[] {
  return [...svg.matchAll(/data-sel="([^"]*)"/g)].map((m) => JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")));
}

describe("plano 2D: escenario de referencia", () => {
  it("recintos: piso libre y perímetro calculados a mano", () => {
    const plan = buildPlan(reference());
    // Cocina: 4 x 3 m menos la columna de 0,3 x 0,3; la columna está suelta y no cambia el contorno: 2 x (4 + 3) = 14 m.
    expect(plan.rooms[0]).toMatchObject({ id: "cocina", areaM2: 11.91, perimeter: 14000, width: 4000, depth: 3000, rect: { x0: 0, z0: 0, x1: 4000, z1: 3000 }, doors: 1, windows: 1, passes: 0 });
    // Baño: 1,5 x 2,2 m, pegado al muro este de la Cocina (origen 4000 + 150).
    expect(plan.rooms[1]).toMatchObject({ id: "bano", areaM2: 3.3, perimeter: 7400, rect: { x0: 4150, z0: 0, x1: 5650, z1: 2200 }, doors: 1, windows: 0 });
    expect(plan.rooms[0].label.lines).toEqual(["Cocina · 11,91 m²", "perímetro 14,00 m"]);
    expect(plan.rooms[1].label.lines).toEqual(["Baño · 3,30 m²", "perímetro 7,40 m"]);
    // La etiqueta queda dentro del piso libre, fuera de la columna y del bajo.
    for (const r of plan.rooms) expect(inside(r.rect, r.label.at[0], r.label.at[1])).toBe(true);
    expect(inside({ x0: 2000, z0: 1000, x1: 2300, z1: 1300 }, ...plan.rooms[0].label.at)).toBe(false);
  });

  it("límites: las bandas más las cotas de fuera", () => {
    const plan = buildPlan(reference());
    // Letra de cotas: el lado mayor de la casa (de -150 a 5800 = 5950) entre 50, en decenas: 120 mm.
    expect(plan.textSize).toBe(120);
    // Cota a 300 mm de la cara exterior (150 + 300 = 450 de la interior); su texto, centrado a 0,35 x 120 + 60 = 102 más afuera, con medio alto de 60: 612.
    expect(plan.bounds).toEqual({ x0: -612, z0: -612, x1: 5650 + 612, z1: 3000 + 612 });
    // El muro compartido no lleva cota de ningún lado: sus medidas ya están en los muros de enfrente.
    expect(plan.dims.map((d) => `${d.roomId}:${d.wall}:${d.value}:${d.inside}`)).toEqual(["cocina:north:4000:false", "cocina:south:4000:false", "cocina:west:3000:false", "bano:north:1500:false", "bano:south:1500:false", "bano:east:2200:false"]);
    expect(plan.dims.find((d) => d.roomId === "cocina" && d.wall === "north")).toMatchObject({ from: [0, -450], to: [4000, -450], text: [2000, -552] });
  });

  it("la puerta del muro compartido sale una vez, como hueco de lado a lado y barriendo hacia la Cocina", () => {
    const plan = buildPlan(reference());
    const doors = plan.openings.filter((o) => o.type === "door");
    expect(doors).toHaveLength(1);
    // De la cara de la Cocina (4000) a la del Baño (4150), de 500 a 1300 desde el norte.
    expect(doors[0]).toMatchObject({ roomId: "cocina", id: "door-east", rect: { x0: 4000, z0: 500, x1: 4150, z1: 1300 } });
    // Bisagra a la izquierda vista desde dentro (mirando al este, la izquierda es el norte), hoja hacia el oeste, adentro.
    expect(doors[0].leaf).toEqual([[4000, 500], [3200, 500]]);
    expect(doors[0].arc).toEqual({ center: [4000, 500], radius: 800, from: [3200, 500], to: [4000, 1300], sweep: 0 });
    // El muro este de la Cocina tiene el hueco; el Baño no dibuja ese muro (de su lado mide 0).
    const east = plan.walls.find((w) => w.roomId === "cocina" && w.wall === "east")!;
    expect(east.rects).toEqual([{ x0: 4000, z0: 0, x1: 4150, z1: 500 }, { x0: 4000, z0: 1300, x1: 4150, z1: 3000 }]);
    expect(east.aliases).toEqual([{ kind: "wall", roomId: "bano", wall: "west" }]);
    expect(plan.walls.some((w) => w.roomId === "bano" && w.wall === "west")).toBe(false);
    // La ventana: hueco en el muro norte con tres líneas a lo largo.
    const win = plan.openings.find((o) => o.type === "window")!;
    expect(win.rect).toEqual({ x0: 1500, z0: -150, x1: 2700, z1: 0 });
    expect(win.lines).toEqual([[[1500, 0], [2700, 0]], [[1500, -75], [2700, -75]], [[1500, -150], [2700, -150]]]);
  });

  it("muebles, macizos y muros cerrados", () => {
    const w = reference();
    const plan = buildPlan(w);
    expect(plan.items).toEqual([expect.objectContaining({ id: "bajo", rect: { x0: 0, z0: 0, x1: 800, z1: 600 }, front: "south", frontLine: [[0, 600], [800, 600]], hanging: false })]);
    expect(plan.blocks).toEqual([expect.objectContaining({ id: "columna", rect: { x0: 2000, z0: 1000, x1: 2300, z1: 1300 }, low: false })]);
    // Siete muros físicos: los cuatro de la Cocina y tres del Baño.
    expect(plan.walls.map((x) => `${x.roomId}:${x.wall}`)).toEqual(["cocina:north", "cocina:east", "cocina:south", "cocina:west", "bano:north", "bano:east", "bano:south"]);
    assertClosed(plan, w);
  });

  it("describePlan cuenta los recintos y con quién comparten", () => {
    expect(describePlan(reference())).toBe([
      'Plano de "Casa": 2 habitación(es). Medidas por dentro; el norte del modelo arriba.',
      "Cocina: 4,00 x 3,00 m por dentro, 11,91 m² libres, perímetro 14,00 m; 1 puerta, 1 ventana; da al este con Baño por el muro este.",
      "Baño: 1,50 x 2,20 m por dentro, 3,30 m² libres, perímetro 7,40 m; 1 puerta; da al oeste con Cocina por el muro oeste.",
      "Total: 15,21 m² libres.",
    ].join("\n"));
  });
});

describe("plano 2D: SVG", () => {
  it("es completo, determinista y no cambia el mundo", () => {
    const w = reference();
    const before = JSON.stringify(w);
    const svg = planSvg(w);
    expect(JSON.stringify(w)).toBe(before);
    buildPlan(w); describePlan(w);
    expect(JSON.stringify(w)).toBe(before);
    expect(planSvg(w)).toBe(svg);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" class="handy-plan" viewBox="[-\d. ]+" width="[\d.]+mm" height="[\d.]+mm"/);
    expect(svg.endsWith("</svg>")).toBe(true);
    expect(svg).toContain("<style>");
    expect(svg).toContain(">Casa</text>");
    expect(svg).toContain(">Cocina · 11,91 m²</text>");
    expect(svg).toContain(">perímetro 14,00 m</text>");
    // Barra de 1 m y escala de impresión.
    expect(svg).toContain(">1 m</text>");
    expect(svg).toMatch(/Escala 1:50/);
    // Cada habitación, muro físico y abertura una vez.
    expect(svg.match(/class="plan-room[ "]/g)).toHaveLength(2);
    expect(svg.match(/class="plan-wall[ "]/g)).toHaveLength(7);
    expect(svg.match(/class="plan-opening /g)).toHaveLength(2);
    expect(svg.match(/class="plan-swing"/g)).toHaveLength(1);
    expect(svg).toContain('<path class="plan-swing" d="M3200 500A800 800 0 0 0 4000 1300"/>');
  });

  it("cada data-sel se pasa al intérprete y selecciona algo que existe", () => {
    const w = reference();
    addPoint(w, "cocina", { kind: "outlet", wall: "south", offset: 1000 });
    addPoint(w, "cocina", { kind: "light", x: 2000, z: 2000 });
    const sels = selections(planSvg(w));
    expect(sels.map((s) => s.kind).sort()).toEqual(["block", "item", "opening", "opening", "point", "point", "room", "room", "wall", "wall", "wall", "wall", "wall", "wall", "wall"]);
    for (const s of sels) {
      const r = runCommand(JSON.parse(JSON.stringify(w)), s, "xyzzy");
      // Una orden que no entiende: el intérprete llegó a lo seleccionado sin decir "no existe".
      expect(r.understood, JSON.stringify(s)).toBe(false);
    }
    // El muro compartido también se puede tomar desde el Baño.
    const alias = planSvg(w).match(/data-alias="([^"]*)"/)![1].replace(/&quot;/g, '"');
    expect(JSON.parse(alias)).toEqual([{ kind: "wall", roomId: "bano", wall: "west" }]);
  });

  it("marca la selección; deja fuera muebles o cotas si se pide", () => {
    const w = reference();
    expect(planSvg(w, { selected: { kind: "wall", roomId: "bano", wall: "west" } })).toContain('<g class="plan-wall plan-selected" data-sel="{&quot;kind&quot;:&quot;wall&quot;,&quot;roomId&quot;:&quot;cocina&quot;,&quot;wall&quot;:&quot;east&quot;}"');
    expect(planSvg(w, { selected: { kind: "item", itemId: "bajo" } })).toContain('class="plan-item plan-selected"');
    expect(planSvg(w, { items: false })).not.toContain('class="plan-item');
    expect(planSvg(w, { dims: false })).not.toContain('class="plan-dim');
    expect(planSvg(w, { frame: false })).not.toContain('class="plan-scale"');
  });

  it("escapa nombres con caracteres raros", () => {
    const w = reference();
    w.name = `Casa "Ñ" & <taller>`;
    w.rooms[0].name = `Cocina <A&B> 'sur'`;
    w.items[0].name = `Bajo "1" & <2>`;
    const svg = planSvg(w);
    expect(svg).not.toContain("<A&B>");
    expect(svg).not.toContain("<taller>");
    expect(svg).toContain("Casa &quot;Ñ&quot; &amp; &lt;taller&gt;");
    expect(svg).toContain("Cocina &lt;A&amp;B&gt; &#39;sur&#39; · 11,91 m²");
    // Solo quedan los caracteres que abren etiquetas: nada de < suelto dentro de un texto.
    for (const text of svg.match(/>[^<]*</g) ?? []) expect(text).not.toMatch(/&(?!amp;|lt;|gt;|quot;|#39;)/);
    expect(describePlan(w)).toContain(`Cocina <A&B> 'sur': 4,00 x 3,00 m`);
  });

  it("la flecha de norte sigue la orientación de la casa", () => {
    const w = reference();
    expect(planSvg(w)).toMatch(/class="plan-north" transform="rotate\(0 /);
    setSite(w, { place: "Bogotá" });
    setSite(w, { north: 90 });
    // El muro norte del modelo mira al este: el norte real queda a la izquierda, girado 90° contra el reloj.
    expect(planSvg(w)).toMatch(/class="plan-north" transform="rotate\(-90 /);
  });
});

describe("plano 2D: otros casos", () => {
  it("muros de grosor distinto en cada lado: esquinas cerradas, sin solapes", () => {
    const w = createWorld("Grosores");
    addRoom(w, { name: "Sala", width: 3000, depth: 2500, wallThickness: { north: 200, east: 100, south: 250, west: 300 } });
    attachRoom(w, { name: "Estudio", width: 2000, depth: 2500, to: "sala", side: "east", wallThickness: { north: 120, east: 180, south: 90 } });
    attachRoom(w, { name: "Patio", width: 3000, depth: 1200, to: "sala", side: "south", wallThickness: 160 });
    const plan = buildPlan(w);
    assertClosed(plan, w);
    expect(plan.walls.find((x) => x.roomId === "sala" && x.wall === "north")!.band).toEqual({ x0: -300, z0: -200, x1: 3100, z1: 0 });
    expect(plan.walls.find((x) => x.roomId === "sala" && x.wall === "west")!.band).toEqual({ x0: -300, z0: 0, x1: 0, z1: 2500 });
  });

  it("habitación en L: la esquina cerrada resta área y el contorno da la vuelta; una columna pegada al muro suma sus dos lados", () => {
    const w = createWorld("L");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    runCommand(w, { kind: "room", roomId: "sala" }, "recorta la esquina noreste 1 x 1 m");
    let r = buildPlan(w).rooms[0];
    // 12 - 1 = 11 m²; el contorno de una L con la esquina recortada mide lo mismo que el rectángulo: 14 m.
    expect([r.areaM2, r.perimeter]).toEqual([11, 14000]);
    addBlock(w, "sala", { name: "Columna", x: 1000, z: 2700, width: 300, depth: 300 });
    r = buildPlan(w).rooms[0];
    // Pegada al muro sur: el contorno entra 300, cruza 300 y sale 300; suma 600.
    expect([r.areaM2, r.perimeter]).toEqual([10.91, 14600]);
    // Una columna suelta no cambia el contorno; pegada a otra que toca el muro, sí.
    expect(freePerimeter({ width: 4000, depth: 3000, blocks: [{ id: "a", name: "A", x: 1000, z: 1000, width: 300, depth: 300 }] })).toBe(14000);
    expect(freePerimeter({ width: 4000, depth: 3000, blocks: [{ id: "a", name: "A", x: 1000, z: 0, width: 300, depth: 300 }, { id: "b", name: "B", x: 1000, z: 300, width: 300, depth: 300 }] })).toBe(15200);
    // Un muro bajo que cruza el cuarto de lado a lado lo parte en dos: cuentan los dos contornos.
    expect(freePerimeter({ width: 4000, depth: 3000, blocks: [{ id: "m", name: "Muro bajo", x: 2000, z: 0, width: 100, depth: 3000, height: 900 }] })).toBe(2 * (2 * 1950 + 2 * 3000));
    assertClosed(buildPlan(w), w);
  });

  it("muro bajo: va con otro trazo, resta piso y no se dibuja como muro alto", () => {
    const w = createWorld("Bajo");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    addBlock(w, "sala", { name: "Muro bajo", x: 1000, z: 1500, width: 1500, depth: 120, height: 900 });
    const plan = buildPlan(w);
    expect(plan.blocks[0]).toMatchObject({ low: true, rect: { x0: 1000, z0: 1500, x1: 2500, z1: 1620 } });
    expect(plan.rooms[0].areaM2).toBe(11.82);
    expect(planSvg(w)).toContain('class="plan-block plan-low"');
  });

  it("muebles colgados a trazos y una isla suelta donde está", () => {
    const w = createWorld("Cocina");
    addRoom(w, { name: "Cocina", width: 4000, depth: 4000 });
    addOpening(w, "cocina", { wall: "south", type: "door", offset: 1600, width: 800, height: 2050 });
    buildKitchen(w, { roomId: "cocina", wall: "north", island: true });
    const plan = buildPlan(w);
    const island = w.items.filter((i) => i.gap);
    expect(island.length).toBeGreaterThan(0);
    for (const i of island) {
      const p = plan.items.find((x) => x.id === i.id)!;
      // Suelta frente a la fila: su espalda a `gap` de su muro.
      const back = { north: p.rect.z0, south: 4000 - p.rect.z1, west: p.rect.x0, east: 4000 - p.rect.x1 }[i.wall];
      expect(back).toBe(i.gap);
      expect(p.hanging).toBe(false);
    }
    expect(plan.items.some((i) => i.hanging)).toBe(true);
    expect(planSvg(w)).toContain('class="plan-item plan-hanging"');
    assertClosed(plan, w);
  });

  it("puntos: los de muro en su cara interior y las luces en el techo, con un símbolo por tipo", () => {
    const w = createWorld("P");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    for (const kind of ["outlet", "switch", "data", "water", "drain", "gas"] as const) addPoint(w, "sala", { kind, wall: "south", offset: 500 + 500 * ["outlet", "switch", "data", "water", "drain", "gas"].indexOf(kind) });
    addPoint(w, "sala", { kind: "light", x: 1000, z: 1200 });
    const plan = buildPlan(w);
    const r = plan.pointSize;
    // En el muro sur la izquierda es el este: la toma a 500 queda en x = 3500, apoyada en la cara (z = 3000).
    expect(plan.points[0]).toMatchObject({ kind: "outlet", at: [3500, 3000 - r], wall: "south" });
    expect(plan.points.at(-1)).toMatchObject({ kind: "light", at: [1000, 1200] });
    const svg = planSvg(w);
    for (const kind of ["outlet", "switch", "data", "light", "water", "drain", "gas"]) expect(svg).toContain(`class="plan-point plan-${kind}"`);
  });

  it("un muro de grosor 0 no dibuja banda, y dos habitaciones con muro propio cada una dibujan cada su mitad", () => {
    const w = createWorld("Dos");
    addRoom(w, { name: "A", width: 3000, depth: 3000 });
    addRoom(w, { name: "B", width: 3000, depth: 3000, origin: [3300, 0] });
    addOpening(w, "a", { wall: "east", type: "pass", offset: 1000, width: 900, height: 2100 });
    const plan = buildPlan(w);
    expect(plan.walls).toHaveLength(8);
    expect(plan.openings).toHaveLength(1);
    // El paso atraviesa los dos muros: de la cara de A (3000) a la de B (3300), con dos líneas de borde.
    expect(plan.openings[0]).toMatchObject({ rect: { x0: 3000, z0: 1000, x1: 3300, z1: 1900 }, lines: [[[3000, 1000], [3300, 1000]], [[3000, 1900], [3300, 1900]]] });
    assertClosed(plan, w);
    // Las cotas de ese muro no se cruzan: va la del muro de enfrente de cada una.
    expect(plan.dims.filter((d) => d.wall === "east" || d.wall === "west").map((d) => `${d.roomId}:${d.wall}`)).toEqual(["a:west", "b:east"]);
  });

  it("un muro que da a dos vecinas lleva las puertas de las dos, y una puerta guardada en la vecina corta la banda", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 4000, depth: 3000 });
    attachRoom(w, { name: "Baño", width: 1500, depth: 1400, to: "cocina", side: "east" });
    attachRoom(w, { name: "Ropas", width: 1500, depth: 1300, to: "cocina", side: "east", shift: 1700 });
    addOpening(w, "bano", { wall: "west", type: "door", offset: 300, width: 700, height: 2000 });
    addOpening(w, "ropas", { wall: "west", type: "door", offset: 300, width: 700, height: 2000 });
    const plan = buildPlan(w);
    // Las dos puertas están guardadas en las vecinas (lado de grosor 0): la banda este de la Cocina se corta en las dos.
    expect(plan.walls.find((x) => x.roomId === "cocina" && x.wall === "east")!.rects).toEqual([
      { x0: 4000, z0: 0, x1: 4150, z1: 400 }, { x0: 4000, z0: 1100, x1: 4150, z1: 2000 }, { x0: 4000, z0: 2700, x1: 4150, z1: 3000 },
    ]);
    expect(plan.rooms[0]).toMatchObject({ doors: 2 });
    expect(describePlan(w)).toContain("Cocina: 4,00 x 3,00 m por dentro, 12,00 m² libres, perímetro 14,00 m; 2 puertas;");
    assertClosed(plan, w);
  });

  it("una puerta de la vecina que sigue de largo no abre la esquina de este muro", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 3000, depth: 3000 });
    addRoom(w, { name: "Taller", width: 2000, depth: 2000, origin: [-500, 3300] });
    addOpening(w, "taller", { wall: "north", type: "door", offset: 0, width: 800, height: 2000 });
    const plan = buildPlan(w);
    // La puerta va de x -500 a 300; en la banda de la Cocina el hueco llega solo de su cara (x 0) a 300, y la esquina queda llena.
    expect(plan.walls.find((x) => x.roomId === "cocina" && x.wall === "south")!.rects).toEqual([{ x0: -150, z0: 3000, x1: 0, z1: 3150 }, { x0: 300, z0: 3000, x1: 3150, z1: 3150 }]);
    expect(plan.walls.find((x) => x.roomId === "taller" && x.wall === "north")!.rects).toEqual([{ x0: -650, z0: 3150, x1: -500, z1: 3300 }, { x0: 300, z0: 3150, x1: 1650, z1: 3300 }]);
  });

  it("la etiqueta del recinto no cae sobre un macizo", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Sala", width: 4000, depth: 3000 });
    addBlock(w, "sala", { name: "Columna", x: 1500, z: 1000, width: 1000, depth: 1000 });
    const plan = buildPlan(w), { at, size, lines } = plan.rooms[0].label, block = plan.blocks[0].rect;
    const half = (Math.max(lines[0].length, lines[1].length * 0.7) * 0.58 * size) / 2, h = size * 1.05;
    const cross = Math.max(0, Math.min(at[0] + half, block.x1) - Math.max(at[0] - half, block.x0)) * Math.max(0, Math.min(at[1] + h, block.z1) - Math.max(at[1] - h, block.z0));
    expect(cross).toBe(0);
    expect(inside(plan.rooms[0].rect, at[0], at[1])).toBe(true);
  });

  it("una cocina en L armada se lee sin nombres encimados ni encima de los puntos", () => {
    const w = createWorld("Casa");
    addRoom(w, { name: "Cocina", width: 3600, depth: 3400 });
    const N: Selection = { kind: "wall", roomId: "cocina", wall: "north" };
    runCommand(w, N, "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, N, "punto de gas a 2,9 m de la izquierda");
    expect(runCommand(w, N, "cocina en L con mesón de granito").ok).toBe(true);
    expect(runCommand(w, { kind: "room", roomId: "cocina" }, "isla de 120 x 90").ok).toBe(true);
    // Con la sala al sur la casa es más grande: letras y símbolos más grandes, y el agua y el gas caen bajo los altos.
    attachRoom(w, { name: "Sala", width: 4500, depth: 4000, to: "cocina", side: "south" });
    const plan = buildPlan(w), svg = planSvg(w);
    expect(plan.items.some((i) => i.hanging)).toBe(true);
    // Las cajas de los nombres, leídas del SVG como se dibujan; y las de los símbolos de los puntos.
    const items = svg.slice(svg.indexOf('<g class="plan-items">'), svg.indexOf('<g class="plan-walls">'));
    const texts = [...items.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map((m) => {
      const attr = (k: string) => Number(m[1].match(new RegExp(`${k}="([-\\d.]+)"`))![1]);
      const [x, z, size] = [attr("x"), attr("y"), attr("font-size")], tw = m[2].length * 0.58 * size;
      return { name: m[2], r: m[1].includes("rotate(") ? { x0: x - size / 2, z0: z - tw / 2, x1: x + size / 2, z1: z + tw / 2 } : { x0: x - tw / 2, z0: z - size / 2, x1: x + tw / 2, z1: z + size / 2 } };
    });
    expect(texts.length).toBeGreaterThan(5);
    const over = (a: PlanRect, b: PlanRect) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 1;
    const r = plan.pointSize, symbols = plan.points.map((p) => ({ name: p.name, r: { x0: p.at[0] - r, z0: p.at[1] - r, x1: p.at[0] + r, z1: p.at[1] + r } }));
    const hits: string[] = [];
    for (let a = 0; a < texts.length; a++) {
      for (let b = a + 1; b < texts.length; b++) if (over(texts[a].r, texts[b].r)) hits.push(`${texts[a].name} / ${texts[b].name}`);
      for (const s of symbols) if (over(texts[a].r, s.r)) hits.push(`${texts[a].name} / ${s.name}`);
    }
    expect(hits).toEqual([]);
  });

  it("una casa vacía también da un SVG válido", () => {
    const svg = planSvg(createWorld("Vacía"));
    expect(svg).toMatch(/^<svg /);
    expect(describePlan(createWorld("Vacía"))).toBe('Plano de "Vacía": 0 habitación(es). Medidas por dentro; el norte del modelo arriba.\nTotal: 0,00 m² libres.');
  });
});
