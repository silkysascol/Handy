import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHandyServer } from "../src/server.js";
import { WorldStore } from "../src/world-tools.js";

describe("Handy MCP server", () => {
  it("expone las herramientas y diseña un gabinete", async () => {
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer();
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);

    const tools = await client.listTools();
    expect(tools.tools.map((t) => t.name).filter((n) => !n.startsWith("world_")).sort()).toEqual(["check_collisions", "cutlist", "design_cabinet", "price_list", "price_remove", "price_set", "prices_needed", "search_prices"]);

    const res = await client.callTool({ name: "design_cabinet", arguments: { width: 800, height: 2000, depth: 500, shelves: 3, doors: 2 } });
    const text = (res.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toContain("Gabinete 800 x 2000 x 500 mm");
    expect(text).toContain("Cotización aprox.");

    const col = await client.callTool({ name: "check_collisions", arguments: { width: 600, height: 700, depth: 350, doors: 1, obstacles: [{ id: "w", name: "muro izquierdo", min: [-200, 0, -1000], max: [0, 2600, 3000] }] } });
    expect((col.content as Array<{ type: string; text: string }>)[0].text).toContain("muro izquierdo");
    await client.close();
  });

  it("la IA puede crear el mundo, colocar muebles, revisar, cotizar y exportar", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };

    expect((await call("world_describe")).isError).toBe(true);
    await call("world_create", { name: "Mi casa" });
    expect((await call("world_create", { name: "Otra" })).isError).toBe(true);
    await call("world_add_room", { name: "Dormitorio", width: 3600, depth: 3200 });
    await call("world_add_opening", { roomId: "dormitorio", wall: "south", type: "door", offset: 200, width: 800, height: 2050 });

    const attached = await call("world_add_room", { name: "Baño", width: 1500, depth: 2200, attachTo: "dormitorio", side: "east" });
    expect(attached.data.room).toMatchObject({ id: "bano", origin: [3600 + 150, 0] });
    expect(attached.data.room.wallThickness.west).toBe(0);
    // A 10 cm de la derecha del muro oeste del baño: del lado del dormitorio queda de 100 a 800 de su muro este.
    await call("world_command", { roomId: "bano", wall: "west", text: "puerta de 70 x 205 a 10 cm de la derecha" });
    expect((await call("world_describe")).text).toMatch(/muro este \(east\): largo 3200, grosor 150, compartido con Baño \(su muro oeste\); puerta 700x2050 en 100–800/);
    expect((await call("world_add_room", { name: "X", width: 1500, depth: 2200, attachTo: "dormitorio" })).isError).toBe(true);

    const runs = await call("world_free_runs", { roomId: "dormitorio", height: 2000 });
    expect(runs.text).toContain("muro sur: 1000–3600");

    const placed = await call("world_place_cabinet", { roomId: "dormitorio", wall: "east", offset: 0, name: "Armario", width: 600, height: 2000, depth: 500, doors: 1 });
    expect(placed.text).toContain("choca con muro norte");
    await call("world_remove_item", { itemId: "armario" });
    // Con las bisagras al otro lado, esa misma puerta ya no pega contra el muro.
    const hinged = await call("world_place_cabinet", { roomId: "dormitorio", wall: "east", offset: 0, name: "Armario", width: 600, height: 2000, depth: 500, doors: 1, hingeSide: "right" });
    expect(hinged.data.item.params.hingeSide).toBe("right");
    expect(hinged.text).not.toContain("choca con");
    await call("world_remove_item", { itemId: hinged.data.item.id });
    const ok = await call("world_place_cabinet", { roomId: "dormitorio", wall: "east", offset: 1000, name: "Armario", width: 800, height: 2000, depth: 500, doors: 2, shelves: 3 });
    expect(ok.data.issues).toEqual([]);

    const moved = await call("world_command", { itemId: "armario", text: "muévelo 20 cm a la derecha" });
    expect(moved.text).toContain("de 1200 a 2000");
    const door = await call("world_command", { roomId: "dormitorio", wall: "north", text: "pon una ventana de 120 x 100 a 1 m de la izquierda" });
    expect(door.text).toContain("Ventana de 1200 x 1000");
    expect((await call("world_command", { itemId: "armario", text: "hazlo volar" })).isError).toBe(true);
    const upd = await call("world_update_item", { itemId: "armario", shelves: 5, width: 760 });
    expect(upd.data.item.params).toMatchObject({ shelves: 5, width: 760, height: 2000 });

    const closet = await call("world_place_cabinet", { roomId: "dormitorio", wall: "west", offset: 0, name: "Closet", width: 1800, height: 2200, depth: 600, dividers: 2, drawers: 3, hangingBar: true, doors: 6, plinthHeight: 80 });
    expect(closet.isError).toBeFalsy();
    expect(closet.data.item.params).toMatchObject({ dividers: 2, drawers: 3, hangingBar: true, doors: 6 });
    expect((await call("world_describe")).text).toContain("2 división(es), 3 cajón(es), barra de colgar");
    expect((await call("world_place_cabinet", { roomId: "dormitorio", wall: "north", offset: 0, width: 1200, height: 2000, depth: 500, dividers: 1, doors: 3 })).isError).toBe(true);
    await call("world_remove_item", { itemId: "closet" });

    expect((await call("world_describe")).text).toContain("Armario (id: armario)");
    expect((await call("world_check")).text).toContain("Sin avisos");
    const quote = await call("world_quote");
    expect(quote.data.subtotal).toBeGreaterThan(50);
    expect(quote.data.missingCount).toBe(0);

    const frame = await call("world_place_frame", { roomId: "dormitorio", wall: "north", offset: 2300, type: "table", width: 1200, height: 750, depth: 600 });
    expect(frame.text).toContain("2 barra(s) de 6 m de Tubo cuadrado 40 x 40");
    expect(frame.data.item.kind).toBe("frame");
    expect((await call("world_command", { itemId: "mesa-de-tubo", text: "atornillada" })).text).toContain("atornillada");
    expect((await call("world_cutplan")).text).toContain("barra(s) de 6 m");
    await call("world_remove_item", { itemId: "mesa-de-tubo" });

    expect((await call("world_floor_plan", { roomId: "dormitorio" })).isError).toBe(true);
    const floor = await call("world_command", { roomId: "dormitorio", text: "piso de porcelanato 60 x 60" });
    expect(floor.text).toMatch(/Necesitas \d+ piezas/);
    const fp = await call("world_floor_plan", { roomId: "dormitorio" });
    expect(fp.text).toContain("Pega flexible para porcelanato");
    const withFloor = await call("world_quote");
    expect(withFloor.data.groups.floors).toBeGreaterThan(0);
    expect(withFloor.data.subtotal).toBeGreaterThan(quote.data.subtotal);

    const cut = await call("world_cutplan");
    expect(cut.text).toMatch(/tablero\(s\) de Melamina 18 mm Blanco/);
    expect(readFileSync(cut.data.html, "utf8")).toContain("Plano de corte");
    expect(readFileSync(cut.data.csv, "utf8").split("\n")[0]).toContain("Pieza;Cantidad");

    const itemId = (await call("world_describe")).data.world.items[0].id;
    const assembly = await call("world_assembly", { itemId });
    expect(assembly.text).toMatch(/^Armado de .+: \d+ pasos/);
    expect(assembly.text).toContain("1. Une el piso y el techo al costado izquierdo [A, D, C");
    expect(assembly.data.steps.length).toBeGreaterThanOrEqual(4);
    expect(readFileSync(assembly.data.html, "utf8")).toContain('<section class="step">');
    const guided = await call("world_assembly", { itemId, level: "guided" });
    expect(guided.data.steps.length).toBeGreaterThan(assembly.data.steps.length);
    expect(guided.text).toMatch(/a\) Extiende todas las piezas/);
    expect(guided.text).toMatch(/Comprobar: /);
    expect(readFileSync(guided.data.html, "utf8")).toContain("Plano de perforación");
    const drilling = await call("world_drilling", { itemId });
    expect(drilling.text).toMatch(/Costado izquierdo · cara de \d+ x \d+ mm/);
    expect(drilling.text).toMatch(/línea a \d+ mm desde abajo; taladros a /);
    expect(drilling.data.sheets.length).toBeGreaterThan(3);
    expect((await call("world_assembly", { itemId: "no-existe" })).isError).toBe(true);

    // Muebles sueltos: una mesa en medio del cuarto, que la IA gira y acerca; con poco paso, avisa.
    const island = await call("world_place_frame", { roomId: "dormitorio", wall: "north", offset: 1200, gap: 1300, type: "table", width: 1200, height: 750, depth: 600 });
    expect(island.text).toMatch(/colocada suelta, a 1300 mm del muro norte/);
    expect(island.data.item.gap).toBe(1300);
    const turned = await call("world_update_item", { itemId: island.data.item.id, rotate: 1 });
    expect(turned.data.item.wall).toBe("east");
    const close = await call("world_update_item", { itemId: island.data.item.id, gap: 400 });
    expect(close.text).toMatch(/, a 400 mm del muro este, de /);
    expect(close.text).toMatch(/queda un paso de 400 mm/);
    expect((await call("world_update_item", { itemId: island.data.item.id, gap: 9000 })).isError).toBe(true);
    expect((await call("world_describe")).text).toMatch(/suelta, separada 400 del muro/);
    await call("world_remove_item", { itemId: island.data.item.id });

    // Habitación en L y columnas: la IA cierra una esquina, pone una columna y la mueve con una orden.
    const corner = await call("world_add_block", { roomId: "dormitorio", name: "Esquina cerrada", x: 0, z: 2400, width: 1200, depth: 800 });
    expect(corner.text).toMatch(/Esquina cerrada \(id: esquina-cerrada\) de 1200 x 800 mm en Dormitorio/);
    expect(corner.data.freeAreaM2).toBeCloseTo(3.6 * 3.2 - 1.2 * 0.8, 5);
    const column = await call("world_add_block", { roomId: "dormitorio", x: 1500, z: 1400, width: 300, depth: 300 });
    const movedCol = await call("world_command", { roomId: "dormitorio", blockId: column.data.block.id, text: "muévela 20 cm al este" });
    expect(movedCol.text).toMatch(/Columna: a 1700 mm del muro oeste/);
    expect((await call("world_describe")).text).toMatch(/Macizos .* Piso libre: /);
    expect((await call("world_add_block", { roomId: "dormitorio", x: 3500, z: 0, width: 300, depth: 300 })).isError).toBe(true);
    await call("world_remove_block", { roomId: "dormitorio", blockId: column.data.block.id });
    await call("world_remove_block", { roomId: "dormitorio", blockId: "esquina-cerrada" });
    expect((await call("world_remove_block", { roomId: "dormitorio", blockId: "esquina-cerrada" })).isError).toBe(true);

    // Electricidad: la IA pone un interruptor y una luz, reparte tomas y ve dónde no perforar.
    const sw = await call("world_add_point", { roomId: "dormitorio", kind: "switch", wall: "south", offset: 1150 });
    expect(sw.text).toMatch(/Interruptor \(id: interruptor\) en el muro sur, a 1150 mm de la izquierda y 1100 mm del piso/);
    await call("world_add_point", { roomId: "dormitorio", kind: "light", x: 1800, z: 1600 });
    expect((await call("world_add_point", { roomId: "dormitorio", kind: "outlet", wall: "south", offset: 600 })).isError).toBe(true);
    const elec = await call("world_electrical", { roomId: "dormitorio", spread: true });
    expect(elec.text).toMatch(/Repartí \d+ toma\(s\)/);
    expect(elec.text).toMatch(/No perforar sin comprobar, de piso a techo: .*muro sur de 1050 a 1250 \(Interruptor\)/);
    expect(elec.data.takeoff.outlets).toBeGreaterThan(1);
    expect(elec.data.takeoff.conduitM).toBeGreaterThan(5);
    const raised = await call("world_command", { roomId: "dormitorio", pointId: "interruptor", text: "súbela 10 cm" });
    expect(raised.text).toMatch(/1200 mm del piso/);
    const withElec = await call("world_quote");
    expect(withElec.data.groups.electrical).toBeGreaterThan(0);
    for (const p of (await call("world_electrical", { roomId: "dormitorio" })).data.points) await call("world_command", { roomId: "dormitorio", pointId: p.id, text: "quítala" });
    expect((await call("world_quote")).data.groups.electrical).toBe(0);

    // Sol: la IA fija la ciudad y la orientación y pregunta por las ventanas.
    expect((await call("world_sun")).isError).toBe(true);
    const site = await call("world_set_site", { place: "Bogotá", north: 90 });
    expect(site.text).toMatch(/Lugar: Bogotá .* El muro norte del modelo mira al este \(90°\)/);
    const sunDay = await call("world_sun", { roomId: "dormitorio", date: "2026-03-21", time: "08:00" });
    expect(sunDay.text).toMatch(/Dormitorio, ventana del muro norte \(mira al este\): \d,\d h de sol directo, de 6:\d\d a\. m\./);
    expect(sunDay.text).toMatch(/A las 08:00 del 2026-03-21 el sol está a \d+(\.\d+)?° de altura y viene del este/);
    expect(sunDay.data.days[0].windows[0].hours).toBeGreaterThan(4);
    expect((await call("world_sun")).data.days).toHaveLength(3);
    expect((await call("world_set_site", { place: "Springfield" })).isError).toBe(true);

    // Cubierta con esquinas redondeadas: la IA coloca una isla y el despiece trae la plantilla.
    const isle = await call("world_place_cabinet", { roomId: "dormitorio", wall: "north", offset: 1200, gap: 1300, name: "Isla", width: 1200, height: 900, depth: 500, drawers: 3, countertop: true, cornerRadius: 60 });
    expect(isle.data.item.params.countertop).toEqual({ overhang: 20, cornerRadius: 60, roundAll: true });
    expect((await call("world_command", { itemId: isle.data.item.id, text: "radio 9 cm" })).text).toMatch(/las 4 esquinas redondeadas a R90 mm/);
    const roundCut = await call("world_cutplan", { itemIds: [isle.data.item.id] });
    expect(readFileSync(roundCut.data.html, "utf8")).toContain("Plantilla R90 mm, tamaño real");
    const roundSteps = await call("world_assembly", { itemId: isle.data.item.id, level: "normal" });
    expect(roundSteps.text).toMatch(/Redondea las esquinas/);
    expect((await call("world_place_frame", { roomId: "dormitorio", wall: "south", offset: 1500, type: "table", width: 1000, height: 750, depth: 600, cornerRadius: 900 })).isError).toBe(true);
    await call("world_remove_item", { itemId: isle.data.item.id });

    // Agua, desagüe y gas: la IA pone el lavamanos y la estufa, y el presupuesto los suma aparte.
    const sink = await call("world_add_fixture", { roomId: "dormitorio", fixture: "lavamanos", wall: "south", offset: 2400, hot: true });
    expect(sink.text).toMatch(/Lavamanos en el muro sur: Agua · lavamanos \(id: agua-lavamanos\) a 2300 de la izquierda y 550 del piso; Desagüe · lavamanos/);
    expect(sink.data.points).toHaveLength(3);
    const gasPoint = await call("world_add_point", { roomId: "dormitorio", kind: "gas", wall: "south", offset: 3200 });
    expect(gasPoint.data.point.height).toBe(700);
    expect((await call("world_quote")).data.groups.services).toBeGreaterThan(0);
    expect((await call("world_add_fixture", { roomId: "dormitorio", fixture: "lavadora", wall: "south", offset: 600 })).isError).toBe(true);
    for (const p of [...sink.data.points, gasPoint.data.point]) await call("world_command", { roomId: "dormitorio", pointId: p.id, text: "quítala" });
    expect((await call("world_quote")).data.groups.services).toBe(0);

    // Cocina: la IA primero propone y, con el visto bueno, coloca.
    await call("world_add_fixture", { roomId: "bano", fixture: "lavaplatos", wall: "east", offset: 1100 });
    const proposal = await call("world_kitchen", { roomId: "bano", wall: "east", uppers: false });
    expect(proposal.isError, proposal.text).toBeFalsy();
    expect(proposal.data.applied).toBe(false);
    expect(proposal.text).toMatch(/Cocina de \d+ mm en el muro este.*con mesón corrido/);
    expect(proposal.text).toMatch(/Propuesta sin colocar/);
    const itemsBefore = (await call("world_describe")).data.world.items.length;
    const kitchenPlaced = await call("world_kitchen", { roomId: "bano", wall: "east", uppers: false, apply: true });
    expect(kitchenPlaced.data.itemIds.length).toBe(proposal.data.plan.modules.length);
    expect(kitchenPlaced.data.itemIds).toContain("bajo-lavaplatos");
    expect((await call("world_describe")).data.world.items.length).toBe(itemsBefore + kitchenPlaced.data.itemIds.length);
    for (const id of kitchenPlaced.data.itemIds) await call("world_remove_item", { itemId: id });
    for (const id of ["agua-lavaplatos", "desague-lavaplatos"]) await call("world_command", { roomId: "bano", pointId: id, text: "quítala" });

    // Cocina con electrodomésticos: reserva sitio para la nevera, respeta el lavavajillas que ya estaba y dice lo que no coloca.
    expect(proposal.data.plan).toMatchObject({ appliances: [], skipped: [] });
    const dishwasher = await call("world_place_appliance", { roomId: "dormitorio", wall: "west", offset: 1600, type: "dishwasher" });
    const fridgeKitchen = { roomId: "dormitorio", wall: "west", appliances: [{ type: "fridge" }, { type: "dishwasher" }] };
    const fridgeProposal = await call("world_kitchen", fridgeKitchen);
    expect(fridgeProposal.isError, fridgeProposal.text).toBeFalsy();
    expect(fridgeProposal.data.applied).toBe(false);
    expect(fridgeProposal.data.plan.appliances).toMatchObject([{ type: "fridge", name: "Nevera", offset: 25 }, { type: "dishwasher", offset: 1600, existingId: dishwasher.data.item.id }]);
    expect(fridgeProposal.data.plan.appliances[0].existingId).toBeUndefined();
    expect(fridgeProposal.data.plan.skipped).toEqual([{ type: "dishwasher", reason: "Lavavajillas: ya está en este muro. Queda en su sitio." }]);
    expect(fridgeProposal.data.plan.modules[0].params).toMatchObject({ doors: 1, hingeSide: "right" });
    expect(fridgeProposal.text).toMatch(/2 electrodoméstico\(s\).*\nDe izquierda a derecha: Nevera 700 · .* · Lavavajillas 600 \(ya estaba\) · /);
    expect(fridgeProposal.text).toContain("Lavavajillas: ya está en este muro. Queda en su sitio.");
    // Mueble puente: con altos sale sobre la nevera, entre los altos del plan; con bridge: false no sale y lo demás es igual.
    type Module = { name: string; offset: number; elevation: number; params: { width: number; height: number } };
    const bridgeOf = (plan: { modules: Module[] }) => plan.modules.filter((m) => m.name === "Puente nevera").map((m) => [m.offset, m.params.width, m.elevation, m.params.height]);
    expect(bridgeOf(fridgeProposal.data.plan)).toEqual([[0, 750, 1800, 400]]);
    expect(fridgeProposal.text).toMatch(/\nAltos: Puente nevera 750 · Alto 1 /);
    expect(fridgeProposal.text).toContain("\nPuente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre la nevera. Mide la tuya antes de cortar");
    const noBridge = await call("world_kitchen", { ...fridgeKitchen, bridge: false });
    expect(bridgeOf(noBridge.data.plan)).toEqual([]);
    expect(noBridge.text).not.toMatch(/[Pp]uente/);
    expect(noBridge.data.plan.modules).toEqual(fridgeProposal.data.plan.modules.filter((m: Module) => m.name !== "Puente nevera"));
    expect(noBridge.data.plan.appliances).toEqual(fridgeProposal.data.plan.appliances);
    // Con el alto real de la nevera el puente se acomoda; si no le quedan 300 mm, no se pone y lo dice; fuera de rango, error.
    const tallFridge = await call("world_kitchen", { roomId: "dormitorio", wall: "west", appliances: [{ type: "fridge", height: 1850 }] });
    expect(tallFridge.data.plan.appliances[0]).toMatchObject({ type: "fridge", params: { width: 700, height: 1850 } });
    expect(bridgeOf(tallFridge.data.plan)).toEqual([[0, 750, 1900, 300]]);
    const tooTall = await call("world_kitchen", { roomId: "dormitorio", wall: "west", appliances: [{ type: "fridge", height: 1900 }] });
    expect(bridgeOf(tooTall.data.plan)).toEqual([]);
    expect(tooTall.text).toContain("\nPuente nevera: sin poner. La nevera llega a 1900 mm del piso y encima no quedan los 300 mm que pide el mueble.");
    const badHeight = await call("world_kitchen", { roomId: "dormitorio", wall: "west", apply: true, appliances: [{ type: "fridge", height: 2500 }] });
    expect([badHeight.isError, badHeight.text]).toEqual([true, "Nevera: el alto va de 1400 a 2100 mm; pediste 2500."]);
    const itemsBeforeFridge = (await call("world_describe")).data.world.items.length;
    const narrowFridge = await call("world_kitchen", { roomId: "dormitorio", wall: "west", apply: true, appliances: [{ type: "fridge", width: 450 }] });
    expect(narrowFridge.isError).toBe(true);
    expect(narrowFridge.text).toBe("Nevera: el ancho va de 500 a 1000 mm; pediste 450.");
    expect((await call("world_kitchen", { roomId: "dormitorio", wall: "west", apply: true, appliances: [{ type: "washer" }] })).isError).toBe(true);
    expect((await call("world_describe")).data.world.items.length).toBe(itemsBeforeFridge);
    const fridgePlaced = await call("world_kitchen", { ...fridgeKitchen, apply: true });
    const newAppliances = fridgePlaced.data.plan.appliances.filter((a: { existingId?: string }) => !a.existingId);
    expect(newAppliances).toHaveLength(1);
    expect(fridgePlaced.data.itemIds.length).toBe(fridgePlaced.data.plan.modules.length + newAppliances.length);
    expect(fridgePlaced.data.itemIds[0]).toBe("bajo-1");
    expect(fridgePlaced.data.itemIds).toContain("nevera");
    expect(fridgePlaced.data.itemIds).toContain("puente-nevera");
    expect(fridgePlaced.data.itemIds).not.toContain(dishwasher.data.item.id);
    expect(fridgePlaced.text).toMatch(/Nevera no tiene una toma eléctrica a menos de un metro/);
    const kitchenItems = (await call("world_describe")).data.world.items;
    expect(kitchenItems.length).toBe(itemsBeforeFridge + fridgePlaced.data.itemIds.length);
    expect(kitchenItems.filter((i: { kind: string }) => i.kind === "appliance").map((i: { appliance: { type: string } }) => i.appliance.type).sort()).toEqual(["dishwasher", "fridge"]);
    // El puente es un mueble como los demás: queda sobre la nevera, sin tocarla, y entra a la cotización.
    expect(kitchenItems.find((i: { id: string }) => i.id === "puente-nevera")).toMatchObject({ kind: "cabinet", wall: "west", offset: 0, elevation: 1800, params: { width: 750, height: 400, depth: 350, doors: 2, shelves: 0 } });
    expect(kitchenItems.find((i: { id: string }) => i.id === "nevera")).toMatchObject({ offset: 25, elevation: 0, params: { width: 700, height: 1750 } });
    expect((await call("world_quote", { itemIds: ["puente-nevera"] })).data.groups.furniture).toBeGreaterThan(0);
    expect(fridgePlaced.data.issues.filter((i: { code: string; itemId: string }) => i.itemId === "puente-nevera" && /point-covered|items-overlap|blocks-window|blocks-door|hits-block/.test(i.code))).toEqual([]);
    for (const id of [...fridgePlaced.data.itemIds, dishwasher.data.item.id]) await call("world_remove_item", { itemId: id });
    expect((await call("world_describe")).data.world.items.length).toBe(itemsBeforeFridge - 1);

    // Horno sin punto de gas en la fila: va en su mueble, que es la zona de cocción, con la estufa eléctrica encima y sin alto sobre él.
    const ovenProposal = await call("world_kitchen", { roomId: "dormitorio", wall: "west", appliances: [{ type: "oven" }] });
    expect(ovenProposal.isError, ovenProposal.text).toBeFalsy();
    expect(ovenProposal.data.plan.skipped).toEqual([]);
    const housing = ovenProposal.data.plan.modules.find((m: Module) => m.name === "Bajo horno");
    expect(housing).toMatchObject({ role: "oven", elevation: 0, params: { width: 600, doors: 0, shelves: 0 } });
    expect(ovenProposal.data.plan.appliances).toEqual([{ type: "oven", name: "Horno", offset: housing.offset + 18, elevation: 118, params: { width: 564, height: 600, depth: 550 } }]);
    expect(ovenProposal.data.plan.modules.filter((m: Module) => m.elevation === 1500 && m.offset < housing.offset + 600 && m.offset + m.params.width > housing.offset)).toEqual([]);
    expect(ovenProposal.text).toContain("\nSobre la estufa dejé libre para la campana.");
    expect(ovenProposal.text).toContain("\nBajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito.");
    expect(ovenProposal.text).not.toContain("Horno: sin colocar");
    // Con un punto de gas en ese tramo vuelve junto al módulo de la estufa, como siempre.
    const gasForOven = await call("world_add_point", { roomId: "dormitorio", kind: "gas", wall: "west", offset: 1500 });
    const gasOven = await call("world_kitchen", { roomId: "dormitorio", wall: "west", appliances: [{ type: "oven" }] });
    expect(gasOven.data.plan.modules.filter((m: Module) => /^Bajo (estufa|horno)$/.test(m.name)).map((m: Module) => m.name).sort()).toEqual(["Bajo estufa", "Bajo horno"]);
    expect(gasOven.text).not.toMatch(/eléctrica o de inducción/);
    await call("world_command", { roomId: "dormitorio", pointId: gasForOven.data.point.id, text: "quítala" });
    expect((await call("world_describe")).data.world.items.length).toBe(itemsBeforeFridge - 1);

    // Horno de torre: tres cajas junto a la nevera, con el horno en la del medio, sin alto ni mesón encima. Entra a la cotización y se quita como lo demás.
    const towered = await call("world_kitchen", { roomId: "dormitorio", wall: "west", apply: true, appliances: [{ type: "fridge" }, { type: "oven", tower: true }] });
    expect(towered.isError, towered.text).toBeFalsy();
    expect(towered.data.plan.skipped).toEqual([]);
    const cajas = towered.data.plan.modules.filter((m: Module) => m.role === "tower");
    expect(cajas.map((m: Module) => [m.name, m.elevation, m.params.width, m.params.height])).toEqual([["Torre · bajo", 0, 600, 720], ["Torre · horno", 720, 600, 660], ["Torre · alto", 1380, 600, 820]]);
    const tower0 = cajas[0].offset;
    expect(towered.data.plan.appliances.find((a: { type: string }) => a.type === "oven")).toEqual({ type: "oven", name: "Horno", offset: tower0 + 18, elevation: 738, params: { width: 564, height: 600, depth: 550 } });
    expect(towered.data.plan.modules.filter((m: Module) => m.role !== "tower" && m.offset < tower0 + 600 && m.offset + m.params.width > tower0)).toEqual([]);
    expect(towered.text).toContain("Torre de horno 600 (con Horno)");
    expect(towered.text).toContain("1 torre");
    const towerIds = towered.data.itemIds.filter((id: string) => id.startsWith("torre-"));
    expect(towerIds).toHaveLength(3);
    expect(towered.data.issues.filter((i: { code: string; itemId: string }) => towerIds.includes(i.itemId) && !/drill-band|motion-collision/.test(i.code))).toEqual([]);
    expect((await call("world_quote", { itemIds: towerIds })).data.groups.furniture).toBeGreaterThan(0);
    for (const id of towered.data.itemIds) await call("world_remove_item", { itemId: id });
    expect((await call("world_describe")).data.world.items.length).toBe(itemsBeforeFridge - 1);

    // Cocina con sus tomas: sin pedirlas no hay ninguna; con outlets la propuesta las trae y, al colocar, vuelven sus ids.
    await call("world_add_fixture", { roomId: "dormitorio", fixture: "lavaplatos", wall: "west", offset: 1200 });
    const pointsBefore = (await call("world_electrical", { roomId: "dormitorio" })).data.points.length;
    const wiredKitchen = { roomId: "dormitorio", wall: "west", uppers: false, appliances: [{ type: "fridge" }] };
    const unwired = await call("world_kitchen", wiredKitchen);
    expect(unwired.data.plan.points).toEqual([]);
    expect(unwired.text).toContain('Falta por conectar: Nevera (una toma eléctrica).\nPara que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final.');
    const wiredProposal = await call("world_kitchen", { ...wiredKitchen, outlets: true });
    expect(wiredProposal.isError, wiredProposal.text).toBeFalsy();
    expect(wiredProposal.data.applied).toBe(false);
    expect(wiredProposal.data.plan.points).toEqual([{ name: "Toma · nevera", offset: 375, height: 1200, for: "Nevera" }, { name: "Toma · mesón", offset: 2044, height: 1100 }, { name: "Toma · mesón", offset: 2781, height: 1100 }]);
    expect(wiredProposal.text).toContain("\nTomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; 2 sobre el mesón a 1100 del piso, a 2044 y 2781 mm.\n");
    expect(wiredProposal.text).not.toContain("Falta por conectar");
    // Las tomas no mueven nada, y proponer no las crea.
    expect([wiredProposal.data.plan.modules, wiredProposal.data.plan.appliances]).toEqual([unwired.data.plan.modules, unwired.data.plan.appliances]);
    expect((await call("world_electrical", { roomId: "dormitorio" })).data.points.length).toBe(pointsBefore);
    const electricalBefore = (await call("world_quote")).data.groups.electrical;
    const wiredPlaced = await call("world_kitchen", { ...wiredKitchen, outlets: true, apply: true });
    expect(wiredPlaced.data.applied).toBe(true);
    expect(wiredPlaced.data.pointIds).toEqual(["toma-nevera", "toma-meson", "toma-meson-2"]);
    expect(wiredPlaced.text).toContain("\nTomas: toma-nevera, toma-meson, toma-meson-2.");
    expect(wiredPlaced.text).not.toMatch(/no tiene una toma eléctrica/);
    const wiredPoints = (await call("world_electrical", { roomId: "dormitorio" })).data.points.filter((p: { id: string }) => wiredPlaced.data.pointIds.includes(p.id));
    expect(wiredPoints.map((p: { kind: string; wall: string; offset: number; height: number; gfci?: boolean }) => [p.kind, p.wall, p.offset, p.height, p.gfci])).toEqual([["outlet", "west", 375, 1200, true], ["outlet", "west", 2044, 1100, true], ["outlet", "west", 2781, 1100, true]]);
    // Las tomas entran al presupuesto eléctrico.
    expect((await call("world_quote")).data.groups.electrical).toBeGreaterThan(electricalBefore);
    // Con la cocina ya armada no hay tramo: el error no deja tomas sueltas.
    const again = await call("world_kitchen", { ...wiredKitchen, outlets: true, apply: true });
    expect(again.isError).toBe(true);
    expect((await call("world_electrical", { roomId: "dormitorio" })).data.points.length).toBe(pointsBefore + 3);
    for (const id of wiredPlaced.data.itemIds) await call("world_remove_item", { itemId: id });
    for (const id of [...wiredPlaced.data.pointIds, "agua-lavaplatos", "desague-lavaplatos"]) await call("world_command", { roomId: "dormitorio", pointId: id, text: "quítala" });
    expect((await call("world_electrical", { roomId: "dormitorio" })).data.points.length).toBe(pointsBefore - 2);
    // Sin outlets, colocar devuelve la lista de tomas vacía.
    const unwiredPlaced = await call("world_kitchen", { roomId: "dormitorio", wall: "west", uppers: false, apply: true });
    expect(unwiredPlaced.data.pointIds).toEqual([]);
    expect(unwiredPlaced.text).not.toMatch(/Tomas/);
    for (const id of unwiredPlaced.data.itemIds) await call("world_remove_item", { itemId: id });
    expect((await call("world_describe")).data.world.items.length).toBe(itemsBeforeFridge - 1);

    // Electrodomésticos: la IA coloca una lavadora y recibe qué conexiones le faltan.
    const washer = await call("world_place_appliance", { roomId: "dormitorio", wall: "south", offset: 2400, type: "washer", name: "Lavadora LG 19 kg", width: 680, height: 1000, depth: 700 });
    expect(washer.text).toMatch(/Lavadora LG 19 kg \(id: lavadora-lg-19-kg\) de 680 x 1000 x 700 mm en el muro sur/);
    expect(washer.text).toMatch(/no tiene un punto de agua ni un desagüe ni una toma eléctrica a menos de un metro/);
    expect(washer.data.item.kind).toBe("appliance");
    expect((await call("world_assembly", { itemId: washer.data.item.id })).isError).toBe(true);
    const beforeAppliance = (await call("world_quote")).data.subtotal;
    await call("world_remove_item", { itemId: washer.data.item.id });
    expect((await call("world_quote")).data.subtotal).toBe(beforeAppliance);

    // Precios reales: la IA ve qué falta, anota lo que encontró y el presupuesto deja el catálogo de ejemplo.
    expect(withFloor.text).toContain("CATÁLOGO DE EJEMPLO");
    const needed = await call("prices_needed");
    expect(needed.data.pending).toBe(needed.data.rows.length);
    const board = needed.data.rows.find((r: { category: string }) => r.category === "board");
    const set = await call("price_set", { key: board.key, name: "Melamina blanca 18 mm 1830x2440", store: "Madecentro", price: 185000, url: "https://example.test/melamina" });
    expect(set.text).toMatch(/Anotado: Melamina blanca 18 mm 1830x2440 a 185000 COP por tablero en Madecentro/);
    expect(existsSync(join(dir, "precios.json"))).toBe(true);
    const tile = needed.data.rows.find((r: { category: string }) => r.category === "tile");
    await call("price_set", { key: tile.key, name: "Porcelanato 60x60", store: "Homecenter", price: 89900, packSize: 4 });
    const real = await call("world_quote");
    expect(real.data.currency).toBe("COP");
    expect(real.data.ownPrices).toBe(true);
    expect(real.text).toContain("precios propios del usuario");
    expect(real.text).toContain("Por tienda: ");
    expect(real.data.missingCount).toBe(real.data.lines.length - 2);
    const after = await call("prices_needed", { onlyMissing: true });
    expect(after.data.pending).toBe(needed.data.pending - 2);
    expect(after.data.rows.some((r: { key: string }) => r.key === board.key || r.key === tile.key)).toBe(false);
    expect((await call("price_set", { key: "melamina", name: "x", store: "y", price: 1 })).isError).toBe(true);
    expect((await call("price_set", { key: board.key, name: "x", store: "y", price: 1, currency: "USD" })).isError).toBe(true);
    const listed = await call("price_list");
    expect(listed.data.entries).toHaveLength(2);
    await call("price_remove", { id: listed.data.entries[0].id });
    await call("price_remove", { id: listed.data.entries[1].id });
    expect((await call("world_quote")).data.currency).toBe("USD");

    const exported = await call("world_export_gltf");

    expect(existsSync(exported.data.path)).toBe(true);
    expect(JSON.parse(readFileSync(exported.data.path, "utf8")).asset.version).toBe("2.0");
    await client.close();
  });

  it("cocina con el lavavajillas en la punta: lleva costado de remate, la descripción lo dice y entra a la cotización", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    type Module = { name: string; role: string; offset: number; elevation: number; params: { width: number; height: number; depth: number; panelOnly?: boolean; countertop?: { span: number } } };
    // La descripción de la herramienta lo dice en una frase.
    const tool = (await client.listTools()).tools.find((t) => t.name === "world_kitchen")!;
    expect(tool.description).toContain('si al otro lado no cabe un mueble de 300 porque ahí termina la fila, lleva en la punta un costado de remate: un tablero de 18 mm, role "panel", que la cierra y sostiene el mesón');
    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Cocina", width: 1600, depth: 3000 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "lavaplatos", wall: "north", offset: 1100 });
    const plan = await call("world_kitchen", { roomId: "cocina", wall: "north", appliances: [{ type: "dishwasher" }] });
    expect(plan.isError, plan.text).toBeFalsy();
    const panel = plan.data.plan.modules.find((m: Module) => m.role === "panel");
    expect(panel).toEqual({ name: "Costado de remate", role: "panel", offset: 82, elevation: 0, params: { width: 18, height: 900, depth: 618, panelOnly: true, countertop: { span: 1418, cutouts: [{ kind: "sink", x: 638, y: 50, width: 730, depth: 440 }] } } });
    expect(plan.data.plan.skipped).toEqual([]);
    expect(plan.text).toContain("De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800.");
    expect(plan.text).toContain("Costado de remate: cierra la punta junto al lavavajillas y sostiene el mesón.");
    // Al colocarla, el costado es un mueble más: sin avisos propios fuera de los de cualquier mueble, en la cotización y en la descripción del mundo.
    const placed = await call("world_kitchen", { roomId: "cocina", wall: "north", appliances: [{ type: "dishwasher" }], apply: true });
    expect(placed.data.itemIds).toContain("costado-de-remate");
    expect(placed.data.issues.filter((i: { code: string; itemId: string }) => i.itemId === "costado-de-remate" && !/drill-band|motion-collision/.test(i.code))).toEqual([]);
    const quote = await call("world_quote", { itemIds: ["costado-de-remate"] });
    expect(quote.data.groups.furniture).toBeGreaterThan(0);
    expect(quote.text).toContain("Escuadra metálica de 40 mm");
    expect((await call("world_describe")).text).toContain("Costado de remate (id: costado-de-remate): 18 x 900 x 618, en muro norte de 82 a 100; costado de remate: un solo tablero de pie, sin caja ni puertas");
    await client.close();
  });

  it("cocina en L: corner la arma en dos muros, la propuesta dice los dos brazos y con apply devuelve los ids de cada uno", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    type Module = { name: string; offset: number; params: { width: number; blind?: { side: string; width: number } } };
    const tool = (await client.listTools()).tools.find((t) => t.name === "world_kitchen")!;
    expect(tool.description).toContain("Con corner arma una cocina en L");
    expect(tool.inputSchema.properties).toHaveProperty("corner");
    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Cocina", width: 3000, depth: 2600 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "lavaplatos", wall: "north", offset: 1200 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "estufa", wall: "east", offset: 1200 });
    // Sin apply: la propuesta, con los dos brazos, sin tocar el mundo.
    const proposal = await call("world_kitchen", { roomId: "cocina", wall: "north", corner: { side: "right" } });
    expect(proposal.isError, proposal.text).toBeFalsy();
    expect(proposal.data.applied).toBe(false);
    expect(proposal.data.plan).toMatchObject({ wall: "north", from: 0, length: 3000, corner: { side: "right", wall: "east" }, turn: { wall: "east", from: 650, length: 1950 } });
    expect(proposal.data.plan.modules.find((m: Module) => m.name === "Bajo esquinero")).toMatchObject({ offset: 2000, params: { width: 1000, blind: { side: "right", width: 650 } } });
    expect(proposal.text.split("\n").slice(0, 3)).toEqual([
      "Cocina en L de 3000 y 2600 mm, con la esquina entre el muro norte y el muro este.",
      "Muro norte, de 0 a 3000 mm: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 400 · Bajo esquinero 1000; altos: Alto 1 766 · Alto 2 766 · Alto 3 768 · Alto esquinero 700.",
      "Muro este, de 650 a 2600 mm: Bajo estufa 600 · Cajonera de cocina 675 · Bajo 3 675; altos: Alto 4 675 · Alto 5 675.",
    ]);
    expect((await call("world_describe")).data.world.items).toEqual([]);
    // Con apply: los ids de cada brazo por separado, y todos juntos como siempre.
    const placed = await call("world_kitchen", { roomId: "cocina", wall: "north", corner: { side: "right" }, apply: true });
    expect(placed.isError, placed.text).toBeFalsy();
    expect(placed.data.arms.map((a: { wall: string }) => a.wall)).toEqual(["north", "east"]);
    expect(placed.data.arms[0].itemIds).toContain("bajo-esquinero");
    expect(placed.data.arms[1].itemIds).toContain("bajo-estufa");
    expect(placed.data.itemIds).toEqual([...placed.data.arms[0].itemIds, ...placed.data.arms[1].itemIds]);
    expect(placed.text).toContain("Colocados en el muro este: bajo-estufa, cajonera-de-cocina, bajo-3, alto-4, alto-5.");
    expect(placed.data.issues.filter((i: { code: string }) => /items-overlap|blocks-|hits-block|point-covered/.test(i.code))).toEqual([]);
    expect((await call("world_describe")).text).toContain("Bajo esquinero (id: bajo-esquinero): 1000 x 900 x 600, en muro norte de 2000 a 3000; 1 puerta(s) (esquinero ciego: 650 mm sin puerta del lado derecho)");
    // Lo que estorba en la esquina es un error, y no coloca nada.
    await call("world_add_room", { name: "Patio", width: 3000, depth: 2600 });
    await call("world_add_opening", { roomId: "patio", wall: "east", type: "door", offset: 100, width: 800, height: 2050 });
    const before = (await call("world_describe")).data.world.items.length;
    const blocked = await call("world_kitchen", { roomId: "patio", wall: "north", corner: { side: "right" }, apply: true });
    expect([blocked.isError, blocked.text]).toEqual([true, 'No se puede armar la cocina en L: en la esquina del muro norte con el muro este estorba una puerta, en el muro este. Puedes pedir la cocina en línea: escribe "cocina".']);
    expect((await call("world_describe")).data.world.items.length).toBe(before);
    // Sin corner, en línea como siempre.
    const line = await call("world_kitchen", { roomId: "patio", wall: "north" });
    expect(line.data.plan.turn).toBeUndefined();
    expect(line.text).toMatch(/^Cocina de \d+ mm en el muro norte/);
    await client.close();
  });

  it("cocina con isla: island la pone frente a la fila, la describe en una frase y con apply devuelve sus ids aparte", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    const tool = (await client.listTools()).tools.find((t) => t.name === "world_kitchen")!;
    expect(tool.description).toContain("Con island pone además una isla de guardado frente a la fila");
    expect(tool.inputSchema.properties).toHaveProperty("island");
    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Cocina", width: 4000, depth: 4000 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "lavaplatos", wall: "north", offset: 1200 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "estufa", wall: "north", offset: 2900 });
    // Sin apply: la propuesta, con la isla en plan.island y en una frase, sin tocar el mundo.
    const proposal = await call("world_kitchen", { roomId: "cocina", wall: "north", appliances: [{ type: "fridge" }], island: true });
    expect(proposal.isError, proposal.text).toBeFalsy();
    expect(proposal.data.plan.island).toMatchObject({ wall: "south", gap: 1724, from: 910, width: 2190, aisle: 1000, passage: 1724 });
    expect(proposal.data.plan.island.modules.map((m: { name: string; role: string }) => [m.name, m.role])).toEqual([["Isla 1", "island"], ["Isla 2", "island"], ["Isla · cajonera", "island"]]);
    expect(proposal.text).toContain("\nIsla de 2190 mm frente al muro norte, de 910 a 3100 mm, mirando a la cocina: Isla 1 730 · Isla 2 730 · Isla · cajonera 730.\nPasillo de 1000 mm entre los mesones y paso de 1724 mm detrás.\n");
    expect((await call("world_describe")).data.world.items).toEqual([]);
    // Ancho y pasillo pedidos; fuera de rango, error.
    const sized = await call("world_kitchen", { roomId: "cocina", wall: "north", island: { width: 1800, aisle: 1100 } });
    expect(sized.data.plan.island).toMatchObject({ width: 1800, aisle: 1100 });
    const bad = await call("world_kitchen", { roomId: "cocina", wall: "north", island: { aisle: 800 }, apply: true });
    expect([bad.isError, bad.text]).toEqual([true, "Isla: el pasillo va de 900 a 1500 mm; pediste 800."]);
    // Con apply: los ids de la isla aparte, al final de todos.
    const placed = await call("world_kitchen", { roomId: "cocina", wall: "north", appliances: [{ type: "fridge" }], island: true, apply: true });
    expect(placed.isError, placed.text).toBeFalsy();
    expect(placed.data.islandIds).toEqual(["isla-1", "isla-2", "isla-cajonera"]);
    expect(placed.data.itemIds.slice(-3)).toEqual(placed.data.islandIds);
    expect(placed.text).toContain("\nIsla: isla-1, isla-2, isla-cajonera.");
    expect(placed.text).not.toMatch(/Colocados: [^\n]*isla-/);
    expect(placed.data.issues.filter((i: { code: string; itemId: string }) => placed.data.islandIds.includes(i.itemId))).toEqual([]);
    expect((await call("world_describe")).text).toContain("- Isla · cajonera (id: isla-cajonera): 730 x 900 x 600, en muro sur de 900 a 1630, suelto, separado 1724 del muro, mirando al norte");
    expect((await call("world_quote", { itemIds: placed.data.islandIds })).data.groups.furniture).toBeGreaterThan(0);
    // Si no cabe, la cocina sale igual y plan.skipped dice por qué.
    await call("world_add_room", { name: "Chica", width: 4000, depth: 3000 });
    const small = await call("world_kitchen", { roomId: "chica", wall: "north", island: true, apply: true });
    expect(small.isError, small.text).toBeFalsy();
    expect(small.data.islandIds).toBeUndefined();
    expect(small.data.plan.skipped).toEqual([{ type: "island", reason: "Isla: sin colocar. Desde el muro norte, la cocina, un pasillo de 900, la isla y un paso de 900 detrás piden 3076 mm. El cuarto mide 3000." }]);
    expect(small.text).toContain("\nIsla: sin colocar. Desde el muro norte,");
    await client.close();
  });
  it("cocina con mesón de granito y calados: world_kitchen los acepta, los dice, y la cotización y el despiece traen la línea por metro y los calados", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    const tool = (await client.listTools()).tools.find((t) => t.name === "world_kitchen")!;
    expect(tool.inputSchema.properties).toHaveProperty("countertop");
    expect(tool.inputSchema.properties).toHaveProperty("cutouts");
    expect(tool.description).toContain("El mesón lleva dibujados sus calados");
    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Cocina", width: 4000, depth: 3000 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "lavaplatos", wall: "north", offset: 1200 });
    await call("world_add_fixture", { roomId: "cocina", fixture: "estufa", wall: "north", offset: 2900 });
    // La propuesta lo dice en una frase, y los calados en sus notas.
    const proposal = await call("world_kitchen", { roomId: "cocina", wall: "north", countertop: { material: "granito" } });
    expect(proposal.isError, proposal.text).toBeFalsy();
    expect(proposal.text).toContain("\nMesón de granito 20 mm: 4000 mm en total, en 2 piezas. Se compra por metro y lo corta la tienda.\n");
    expect(proposal.text).toContain("\nCalado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda de la pieza 1 del mesón.");
    expect(proposal.data.plan.modules[0].params.countertop).toEqual({ span: 4000, material: "granito", cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }], joints: [2100] });
    // Un calado pedido que no cabe: error con sus números, y nada colocado.
    const bad = await call("world_kitchen", { roomId: "cocina", wall: "north", cutouts: { sink: { width: 780, depth: 480 } }, apply: true });
    expect([bad.isError, bad.text]).toEqual([true, "Calado del lavaplatos de 780 x 480: no cabe entre los costados de su mueble. Bajo lavaplatos mide 800 y entre sus costados quedan 764 mm: el calado puede medir hasta 764 de ancho."]);
    expect((await call("world_describe")).data.world.items).toEqual([]);
    const placed = await call("world_kitchen", { roomId: "cocina", wall: "north", countertop: { material: "granito" }, cutouts: { sink: { width: 700, depth: 450 } }, apply: true });
    expect(placed.isError, placed.text).toBeFalsy();
    // Cotización: la línea por metro, y nada de mesón en la melamina.
    const quote = await call("world_quote");
    expect(quote.text).toContain("\nMesón de granito 20 mm: 4 m x 120 = 480 · Catálogo de ejemplo (precios ficticios)");
    expect(quote.data.lines.find((l: { category: string }) => l.category === "countertop")).toMatchObject({ description: "Mesón de granito 20 mm", qty: 4, unit: "meter", total: 480 });
    // Despiece: el mesón aparte, por metros, y los calados con su medida y su sitio en cada pieza.
    const cut = await call("world_cutplan");
    expect(cut.text).toContain("\nMesón de granito 20 mm: 4 m, en 2 pieza(s) que corta la tienda: Bajo 1 · Mesón corrido · pieza 1 de 2 2100 x 638; Bajo 1 · Mesón corrido · pieza 2 de 2 1900 x 638\n");
    expect(cut.text).toContain("\nCalados: Bajo 1 · Mesón corrido · pieza 1 de 2: Calado del lavaplatos 700 x 450, a 50 del frente y a 850 de la izquierda; Bajo 1 · Mesón corrido · pieza 2 de 2: Calado de la estufa 560 x 490, a 50 del frente y a 520 de la izquierda\n");
    expect(cut.text).not.toMatch(/NO CABEN/);
    expect(cut.data.countertops[0]).toMatchObject({ name: "Mesón de granito 20 mm", meters: 4 });
    expect(readFileSync(cut.data.html, "utf8")).toContain("<h2>Mesón por metro</h2>");
    // El mesón de melamina de siempre: sin línea por metro, con sus calados en el despiece.
    await call("world_add_room", { name: "Otra", width: 4000, depth: 3000 });
    await call("world_add_fixture", { roomId: "otra", fixture: "lavaplatos", wall: "north", offset: 1200 });
    const mel = await call("world_kitchen", { roomId: "otra", wall: "north", countertop: { material: "melamine" }, apply: true });
    expect(mel.data.plan.modules[0].params.countertop).toEqual({ span: 4000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }] });
    expect((await call("world_cutplan", { itemIds: [mel.data.itemIds[0]] })).text).toContain("Calados: Bajo 1 · Mesón corrido: Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda");
    // Más ancho, el calado del lavaplatos quedaría sobre su costado: se quita, y la respuesta lo dice.
    const wider = await call("world_update_item", { itemId: mel.data.itemIds[0], width: 900 });
    expect(wider.isError, wider.text).toBeFalsy();
    expect(wider.text.split("\n")[0]).toBe("Bajo 1: 900 x 900 x 600 mm, en el muro norte, de 0 a 900. Quité el calado del lavaplatos: ya no cabe en el mesón.");
    expect(wider.data.item.params.countertop).toEqual({ span: 4000 });
    await client.close();
  });

  it("plano 2D y correr muros: la IA ve los recintos, baja el SVG y corre un muro compartido sin mover nada más", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      const content = r.content as Array<{ text: string }>;
      return { text: content[0].text, all: content.map((c) => c.text), isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toContain("world_plan");
    expect(names).toContain("world_move_wall");

    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Cocina", width: 4000, depth: 3000 });
    await call("world_add_room", { name: "Baño", width: 1500, depth: 2200, attachTo: "cocina", side: "east" });
    await call("world_add_opening", { roomId: "cocina", wall: "east", type: "door", offset: 500, width: 800, height: 2050 });
    await call("world_add_block", { roomId: "cocina", name: "Columna", x: 2000, z: 1000, width: 300, depth: 300 });
    await call("world_place_cabinet", { roomId: "cocina", wall: "north", offset: 0, name: "Bajo", width: 800, height: 900, depth: 600 });

    const plan = await call("world_plan");
    expect(plan.all).toHaveLength(1);
    expect(plan.text).toContain("Cocina: 4,00 x 3,00 m por dentro, 11,91 m² libres, perímetro 14,00 m; 1 puerta; da al este con Baño por el muro este.");
    expect(plan.text).toContain("Baño: 1,50 x 2,20 m por dentro, 3,30 m² libres, perímetro 7,40 m; 1 puerta; da al oeste con Cocina por el muro oeste.");
    expect(plan.text).toContain("Total: 15,21 m² libres.");
    const drawn = await call("world_plan", { svg: true });
    expect(drawn.all).toHaveLength(2);
    expect(drawn.all[1]).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(drawn.data.svg).toBe(drawn.all[1]);
    expect(drawn.data.svg).toContain("Cocina · 11,91 m²");
    expect(drawn.data.svg).toContain('class="plan-item"');
    expect((await call("world_plan", { svg: true, items: false })).data.svg).not.toContain('class="plan-item"');

    const bajo = (await call("world_describe")).data.world.items[0];
    const moved = await call("world_move_wall", { roomId: "cocina", wall: "east", delta: 300 });
    expect(moved.isError, moved.text).toBeFalsy();
    expect(moved.text).toBe("Muro este corrido 300 mm hacia afuera: Cocina queda de 4300 x 3000; Baño queda de 1200 x 2200.");
    expect(moved.data.neighbor).toMatchObject({ id: "bano", width: 1200, origin: [4450, 0] });
    const after = (await call("world_describe")).data.world;
    expect(after.items[0]).toEqual(bajo);
    expect(after.rooms[0].openings[0]).toMatchObject({ wall: "east", offset: 500 });
    // Lo que no cabe no cambia nada y dice hasta dónde se puede.
    const tooFar = await call("world_move_wall", { roomId: "cocina", wall: "east", delta: 1000 });
    expect([tooFar.isError, tooFar.text]).toEqual([true, "Así Baño quedaría de 200 x 2200 mm, y lo mínimo son 500 mm por lado: corre el muro hasta 700 mm hacia afuera."]);
    expect((await call("world_describe")).data.world).toEqual({ ...after, updatedAt: expect.any(String) });
    // Desde la vecina da lo mismo; y la orden en palabras también corre muros.
    expect((await call("world_move_wall", { roomId: "bano", wall: "west", delta: 300 })).text).toBe("Muro oeste corrido 300 mm hacia afuera: Baño queda de 1500 x 2200; Cocina queda de 4000 x 3000.");
    expect((await call("world_command", { roomId: "cocina", wall: "west", text: "corre el muro 20 cm hacia afuera" })).text).toBe("Muro oeste corrido 200 mm hacia afuera: Cocina queda de 4200 x 3000.");
    expect((await call("world_command", { roomId: "cocina", text: "llámala Cocina abierta" })).text).toBe("Cocina ahora se llama Cocina abierta.");
    expect((await call("world_plan")).text).toContain("Cocina abierta: 4,20 x 3,00 m por dentro");
    await client.close();
  });
  it("puertas con lado y sentido, y dibujar habitaciones: la IA pone la bisagra, ve el aviso door-swing y dibuja un cuarto pegado", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["world_update_opening", "world_draw_room"]));

    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Cocina", width: 4000, depth: 3000 });
    await call("world_add_room", { name: "Baño", width: 1500, depth: 2200, attachTo: "cocina", side: "east" });
    const door = await call("world_add_opening", { roomId: "cocina", wall: "east", type: "door", offset: 500, width: 800, height: 2050, hinge: "right" });
    expect(door.text).toBe("Abertura door-east agregada en el muro este. Puerta del muro este: abre hacia Cocina, bisagra a la derecha mirando desde Cocina.");
    expect(door.data.opening).toMatchObject({ hinge: "right" });
    expect(door.data.opening.swing).toBeUndefined();
    expect((await call("world_add_opening", { roomId: "cocina", wall: "north", type: "window", offset: 500, width: 800, height: 1000, swing: "out" })).text).toBe("Solo las puertas tienen bisagra y sentido de giro: una ventana no abre.");

    // Un bajo en la esquina noreste: queda donde abre la puerta.
    await call("world_place_cabinet", { roomId: "cocina", wall: "north", offset: 3200, name: "Bajo 2", width: 800, height: 900, depth: 600, doors: 2 });
    const check = await call("world_check");
    expect(check.text).toContain("[warning] Bajo 2 queda donde abre la puerta del muro este de Cocina: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera, hazla corrediza o mueve el mueble.");
    const out = await call("world_update_opening", { roomId: "cocina", openingId: "door-east", swing: "out" });
    expect(out.isError, out.text).toBeFalsy();
    expect(out.text).toBe("Puerta del muro este: abre hacia Baño, bisagra a la derecha mirando desde Cocina.");
    expect(out.data.issues).toEqual([]);
    expect((await call("world_update_opening", { roomId: "cocina", openingId: "door-east", swing: "slide" })).text).toBe("Puerta del muro este: corrediza, la hoja corre hacia la derecha mirando desde Cocina.");
    expect((await call("world_update_opening", { roomId: "bano", openingId: "door-east", swing: "in" })).text).toBe('No existe la abertura "door-east" en Baño. Si es de una vecina, cámbiala desde la habitación que la guarda.');
    expect((await call("world_check")).text).not.toContain("donde abre");
    expect((await call("world_describe")).text).toContain("puerta 800x2050 en 500–1300, corrediza, corre hacia la derecha");

    // Dibujar: primero se pregunta, luego se crea; pegada a la Cocina y al Baño.
    const ask = await call("world_draw_room", { x0: 4150, z0: 2350, x1: 6000, z1: 4000, check: true });
    expect(ask.text).toBe("Se puede: 1850 x 1650 mm, compartiendo su muro norte con Baño (su muro sur, desplazada 0) y su muro oeste con Cocina (su muro este, desplazada 2350).");
    expect((await call("world_describe")).data.world.rooms).toHaveLength(2);
    const drawn = await call("world_draw_room", { x0: 4150, z0: 2350, x1: 6000, z1: 4000, name: "Estudio" });
    expect(drawn.text).toBe("Estudio: 1850 x 1650 mm; comparte su muro norte con Baño y su muro oeste con Cocina. Ojo: 200 mm de su muro norte y 850 mm de su muro oeste quedan sin muro, porque el de la otra habitación no llega hasta allá.");
    expect(drawn.data.room).toMatchObject({ id: "estudio", origin: [4150, 2350], wallThickness: { north: 0, west: 0, east: 150, south: 150 } });
    const over = await call("world_draw_room", { x0: 3000, z0: 1000, x1: 5000, z1: 2000 });
    expect([over.isError, over.text]).toEqual([true, "Se monta sobre Cocina."]);
    expect((await call("world_plan")).text).toContain("Estudio: 1,85 x 1,65 m por dentro, 3,05 m² libres, perímetro 7,00 m; sin puertas, ventanas ni pasos; da al norte con Baño por el muro norte y al oeste con Cocina por el muro oeste.");
    await client.close();
  });
  it("recintos: la IA recorta una L, pone un muro interior y traslada habitaciones, sola o con sus vecinas", async () => {
    const dir = mkdtempSync(join(tmpdir(), "handy-"));
    const store = new WorldStore(join(dir, "casa.world.json"));
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const server = createHandyServer(undefined, store);
    await server.connect(serverT);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientT);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text: string }>)[0].text, isError: r.isError, data: r.structuredContent as Record<string, any> };
    };
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(expect.arrayContaining(["world_add_cutout", "world_add_inner_wall", "world_move_room"]));
    await call("world_create", { name: "Casa" });
    await call("world_add_room", { name: "Sala", width: 5000, depth: 4000 });
    await call("world_add_room", { name: "Baño", width: 1500, depth: 2200, attachTo: "sala", side: "east" });
    await call("world_add_opening", { roomId: "sala", wall: "east", type: "door", offset: 500, width: 800, height: 2050 });

    // La esquina noreste tapa la puerta: se pregunta primero y no se crea.
    expect((await call("world_add_cutout", { roomId: "sala", x: 3000, z: 0, width: 2000, depth: 1500, check: true })).text).toBe("No se puede: El recorte taparía la puerta del muro este. Muévela o quítala primero.");
    const bad = await call("world_add_cutout", { roomId: "sala", x: 3000, z: 0, width: 2000, depth: 1500 });
    expect([bad.isError, bad.text]).toEqual([true, "El recorte taparía la puerta del muro este. Muévela o quítala primero."]);
    // A la IA se le dice qué herramienta o qué parámetro usar, no "dilo con palabras".
    expect((await call("world_add_cutout", { roomId: "sala", x: 1000, z: 1000, width: 500, depth: 500 })).text).toBe("Un recorte va pegado a un muro. Para una columna suelta usa world_add_block.");
    expect((await call("world_add_cutout", { roomId: "sala", x: 1000, z: 1000, width: 500, depth: 500, check: true })).text).toBe("No se puede: Un recorte va pegado a un muro. Para una columna suelta usa world_add_block.");
    const l = await call("world_add_cutout", { roomId: "sala", x: 0, z: 0, width: 2000, depth: 1500 });
    expect(l.text).toBe("Recorte (id: recorte) de 2000 x 1500 mm en Sala, a 0 mm del muro oeste y 0 mm del muro norte. Sala queda en L, con 17.00 m² libres y un contorno de 6 vértices.");
    expect(l.data.outline).toMatchObject({ area: 17_000_000, perimeter: 18000, pieces: 1 });
    expect((await call("world_plan")).text).toContain("Sala: en L, 5,00 x 4,00 m por fuera del recorte, 17,00 m² libres, perímetro 18,00 m");

    // Muro interior de muro a muro: se crea y avisa que parte la habitación.
    const wall = await call("world_add_inner_wall", { roomId: "sala", x: 3000, z: 1500, length: 2500, along: "z" });
    expect(wall.text).toBe("Muro interior (id: muro-interior) de 2500 mm de largo y 100 de grosor en Sala, x 3000–3100, z 1500–4000. Piso libre: 16.75 m².");
    expect((await call("world_add_inner_wall", { roomId: "sala", x: 3000, z: 1000, length: 200, along: "x", check: true })).text).toBe("No se puede: Un muro interior mide al menos 300 mm de largo; este mediría 200.");
    expect((await call("world_command", { roomId: "sala", blockId: "muro-interior", text: "grosor 15 cm" })).text).toContain("2500 mm de largo y 150 de grosor");

    // Trasladar: el Baño solo a lo largo de su muro compartido; con sus vecinas, las dos juntas.
    const off = await call("world_move_room", { roomId: "bano", dx: 500 });
    expect([off.isError, off.text]).toEqual([true, 'Baño comparte su muro oeste con Sala. Para moverla sola, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta 500 mm al sur o 150 mm al norte, o usa withNeighbors: true.']);
    const still = await call("world_move_room", { roomId: "sala", dx: 0, dz: 0 });
    expect([still.isError, still.text]).toEqual([undefined, "Sala no se movió: dx y dz son 0."]);
    expect((await call("world_move_room", { roomId: "bano", dz: 300 })).text).toBe("Baño se movió 300 mm al sur.");
    const both = await call("world_move_room", { roomId: "bano", dx: 1000, withNeighbors: true });
    expect(both.text).toBe("Toda la casa se movió 1000 mm al este.");
    expect(both.data.rooms).toEqual([{ id: "sala", origin: [1000, 0] }, { id: "bano", origin: [6150, 300] }]);
    await client.close();
  });
});
