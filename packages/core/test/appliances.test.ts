import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  addFixture, addPoint, addRoom, APPLIANCES, buildCutPlan, checkWorld, createWorld, describeWorld, exportGltf, itemBox, itemModel, mergedModel, placeCabinet, quoteWorld, runCommand,
  StaticCatalogProvider, updateItem, type Selection, type StaticCatalog, type World,
} from "../src/index.js";

const catalog = JSON.parse(readFileSync(new URL("../data/catalog-ejemplo.json", import.meta.url), "utf8")) as StaticCatalog;

function setup(width = 4000, depth = 3000) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width, depth, height: 2400 });
  const wall = (side: "north" | "east" | "south" | "west"): Selection => ({ kind: "wall", roomId: room.id, wall: side });
  return { w, room, wall };
}
const say = (w: World, sel: Selection, text: string) => runCommand(w, sel, text);
const codes = (w: World, id: string) => checkWorld(w).filter((i) => i.itemId === id).map((i) => i.code);

describe("electrodomésticos", () => {
  it("se piden por su nombre y salen con las medidas de costumbre, o con las que se digan", () => {
    const { w, room, wall } = setup();
    let r = say(w, wall("north"), "nevera a 10 cm de la derecha");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toMatch(/^Nevera de 700 x 1750 x 700 mm en el muro norte, de 3200 a 3900 mm\. Necesita al frente 900 mm libres y cerca: toma\. Es un volumen de referencia/);
    expect(w.items[0]).toMatchObject({ kind: "appliance", appliance: { type: "fridge" }, wall: "north", offset: 3200, elevation: 0, params: { width: 700, height: 1750, depth: 700 } });
    expect(itemBox(room, w.items[0])).toEqual({ min: [3200, 0, 0], max: [3900, 1750, 700] });
    r = say(w, wall("east"), "estufa de 76 x 90 x 60 a 50 cm de la izquierda");
    expect(w.items[1]).toMatchObject({ appliance: { type: "range" }, offset: 500, params: { width: 760, height: 900, depth: 600 } });
    say(w, wall("south"), "microondas a 1 m de la izquierda");
    expect(w.items[2]).toMatchObject({ appliance: { type: "microwave" }, elevation: 1000 });
    // "lavadora" es el aparato; "punto de lavadora", sus conexiones; "toma para la lavadora", una toma.
    say(w, wall("west"), "lavadora a 20 cm de la izquierda");
    expect(w.items[3]).toMatchObject({ kind: "appliance", appliance: { type: "washer" } });
    say(w, wall("west"), "punto de lavadora a 50 cm de la izquierda");
    expect(room.points!.map((p) => p.kind)).toEqual(["water", "drain"]);
    say(w, wall("west"), "toma para la lavadora a 1 m de la izquierda a 1,2 m del piso");
    expect(room.points!.at(-1)!.kind).toBe("outlet");
    expect(w.items).toHaveLength(4);
    // Con la habitación seleccionada, pide un muro.
    expect(say(w, { kind: "room", roomId: room.id }, "pon una nevera").message).toMatch(/haz clic en el muro/);
    expect(describeWorld(w)).toMatch(/- Nevera \(id: nevera\): electrodoméstico \(fridge\) 700 x 1750 x 700, en muro norte de 3200 a 3900/);
  });

  it("no se fabrican: fuera del despiece y del precio, y sin reglas de carpintería", async () => {
    const { w, room } = setup();
    const fridge = placeCabinet(w, { roomId: room.id, wall: "north", offset: 100, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    const m = itemModel(fridge);
    expect([m.panels.length, m.hardware.length, m.fixtures!.length, m.fixtures![0].kind]).toEqual([0, 0, 1, "volume"]);
    expect(buildCutPlan(mergedModel(w)).sheets).toEqual([]);
    expect((await quoteWorld(w, [new StaticCatalogProvider(catalog)])).lines).toEqual([]);
    expect(checkWorld(w).filter((i) => i.itemId === fridge.id).every((i) => /connection|clearance/.test(i.code))).toBe(true);
    expect(() => placeCabinet(w, { roomId: room.id, wall: "north", offset: 1000, params: { width: 600, height: 850, depth: 600 }, appliance: { type: "tostadora" } })).toThrow(/No conozco el electrodoméstico/);
    const gltf = JSON.parse(exportGltf(w)) as { nodes: { name?: string }[] };
    expect(gltf.nodes.some((n) => n.name === "Nevera")).toBe(true);
    expect(Object.keys(APPLIANCES)).toEqual(["fridge", "range", "washer", "dishwasher", "oven", "microwave", "dryer"]);
  });

  it("avisa de las conexiones que le faltan a menos de un metro", () => {
    const { w, room } = setup();
    const washer = placeCabinet(w, { roomId: room.id, wall: "north", offset: 1000, params: { width: 600, height: 850, depth: 600 }, appliance: { type: "washer" } });
    let issue = checkWorld(w).find((i) => i.code === "missing-connection")!;
    expect(issue.message).toBe('Lavadora no tiene un punto de agua ni un desagüe ni una toma eléctrica a menos de un metro en Cocina. Le hace falta "punto de lavadora" y una toma en ese muro.');
    addFixture(w, room.id, "lavadora", "north", 1300);
    issue = checkWorld(w).find((i) => i.code === "missing-connection")!;
    expect(issue.message).toMatch(/no tiene una toma eléctrica a menos de un metro/);
    // Una toma lejos no cuenta; una cerca, sí. Y que quede detrás del aparato no es un aviso.
    addPoint(w, room.id, { kind: "outlet", wall: "south", offset: 500, height: 1200 });
    expect(codes(w, washer.id)).toContain("missing-connection");
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 1300, height: 700 });
    expect(checkWorld(w).filter((i) => /missing-connection|point-covered|service-|drill-band/.test(i.code))).toEqual([]);
    // La estufa pide gas y la nevera solo una toma.
    const range = placeCabinet(w, { roomId: room.id, wall: "east", offset: 300, params: { width: 600, height: 900, depth: 600 }, appliance: { type: "range" } });
    expect(checkWorld(w).find((i) => i.itemId === range.id && i.code === "missing-connection")!.message).toMatch(/no tiene un punto de gas/);
    addFixture(w, room.id, "estufa", "east", 600);
    expect(codes(w, range.id)).not.toContain("missing-connection");
  });

  it("avisa si no queda espacio al frente para abrirlo", () => {
    // Un cuarto de 1,5 m de fondo: una nevera de 70 deja 80 cm al frente y pide 90.
    const narrow = setup(3000, 1500);
    const fridge = placeCabinet(narrow.w, { roomId: narrow.room.id, wall: "north", offset: 500, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    expect(checkWorld(narrow.w).find((i) => i.code === "front-clearance")!.message).toBe("Frente a Nevera quedan 800 mm hasta el muro de enfrente; para abrir y usar hacen falta 900.");
    updateItem(narrow.w, fridge.id, { params: { depth: 600 } });
    expect(codes(narrow.w, fridge.id)).not.toContain("front-clearance");
    // Un mueble delante, a medio metro.
    const { w, room } = setup();
    const dish = placeCabinet(w, { roomId: room.id, wall: "north", offset: 1000, params: { width: 600, height: 850, depth: 600 }, appliance: { type: "dishwasher" } });
    placeCabinet(w, { roomId: room.id, wall: "north", offset: 900, gap: 1100, name: "Isla", params: { width: 1200, height: 900, depth: 600 } });
    expect(checkWorld(w).find((i) => i.itemId === dish.id && i.code === "front-clearance")!.message).toMatch(/quedan 500 mm hasta Isla; para abrir y usar hacen falta 900/);
    // Un mueble al lado no le quita espacio al frente.
    w.items[1].offset = 2000;
    expect(codes(w, dish.id)).not.toContain("front-clearance");
  });

  it("se cambia un mueble por un electrodoméstico, y sus partes no se editan", () => {
    const { w, room, wall } = setup();
    say(w, wall("north"), "cajonera de 80 x 90 x 60 a 1 m de la izquierda");
    const sel: Selection = { kind: "item", itemId: w.items[0].id };
    const r = say(w, sel, "cámbialo por un lavavajillas");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toBe("Lavavajillas de 600 x 850 x 600 mm donde estaba Cajonera. Sobra un hueco de 200 mm a su derecha.");
    expect(w.items).toHaveLength(1);
    expect(w.items[0]).toMatchObject({ kind: "appliance", appliance: { type: "dishwasher" }, offset: 1000, wall: "north" });
    const app: Selection = r.select as Selection;
    expect(say(w, app, "agrega una repisa").message).toMatch(/es un electrodoméstico: no lleva puertas, cajones ni repisas/);
    expect(say(w, app, "esquinas redondeadas").ok).toBe(false);
    // Moverlo, medirlo y quitarlo sí.
    expect(say(w, app, "muévelo 30 cm a la derecha").ok).toBe(true);
    expect(w.items[0].offset).toBe(1300);
    expect(say(w, app, "ancho 45 cm").ok).toBe(true);
    expect(w.items[0].params.width).toBe(450);
    expect(say(w, app, "pon una nevera aquí").message).toMatch(/^Nevera de 700 x 1750 x 700 mm donde estaba Lavavajillas\. Es 250 mm más ancho/);
    expect(say(w, r.select === null ? app : { kind: "item", itemId: w.items[0].id }, "quítalo").ok).toBe(true);
    expect(w.items).toHaveLength(0);
    expect(room.points).toBeUndefined();
  });
});
