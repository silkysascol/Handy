#!/usr/bin/env node
/**
 * Pruebas de extremo a extremo del visor, en un navegador real.
 *   pnpm --filter @handy/web e2e            (requiere haber construido: pnpm build)
 * Si Playwright no está instalado se omiten con un aviso, salvo E2E_REQUIRED=1.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPlaywright, openPage, startHandy } from "./harness.mjs";

const playwright = loadPlaywright();
if (!playwright) {
  console.log("Playwright no está disponible: pruebas de navegador omitidas.");
  process.exit(process.env.E2E_REQUIRED === "1" ? 1 : 0);
}
if (!existsSync(join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "index.html"))) {
  console.error("Falta construir el visor: pnpm build");
  process.exit(1);
}

const cases = [];
const test = (name, fn) => cases.push({ name, fn });
const only = process.argv[2];

// ---------------------------------------------------------------------------

test("carga el mundo, muestra precio y sincroniza con el archivo", async ({ h }) => {
  assert.equal((await h.world()).rooms.length, 2);
  assert.match(await h.page.textContent("#price-total"), /\d/);
  assert.match(await h.page.textContent("#sync"), /en vivo/);
});

test("clic en un muro dentro de la vista 3D lo selecciona", async ({ h }) => {
  const hit = await h.clickUntil((s) => s.kind === "wall" && s.roomId === "dormitorio" && s.wall === "north");
  assert.ok(hit, "no se pudo seleccionar el muro norte con clics");
  assert.equal(await h.page.textContent("#cmd-prefix"), "Dormitorio · muro norte ›");
});

test("orden sobre un muro: puerta a una distancia de la pared izquierda", async ({ h, app }) => {
  await h.pick("Muro norte", 0);
  const msg = await h.say("pon una puerta de 80 x 205 a 20 cm de la pared izquierda");
  assert.match(msg, /Puerta de 800 x 2050 mm.*a 200 mm de la izquierda/);
  assert.deepEqual(await h.selection(), { kind: "opening", roomId: "dormitorio", openingId: "door-north" });
  const door = app.readWorld().rooms[0].openings.find((o) => o.id === "door-north");
  assert.deepEqual({ offset: door.offset, width: door.width, height: door.height }, { offset: 200, width: 800, height: 2050 });
  assert.match(await h.say("muévela 30 cm a la derecha"), /a 500 mm de la izquierda/);
  assert.match(await h.say("quítala"), /quitada/);
  assert.equal(app.readWorld().rooms[0].openings.some((o) => o.id === "door-north"), false);
});

test("orden sobre un mueble cambia medidas y el precio", async ({ h }) => {
  const before = await h.page.textContent("#price-total");
  await h.pick("Armario", 0);
  assert.match(await h.say("agrega una repisa"), /4 repisa/);
  assert.match(await h.say("ensancha 10 cm"), /ancho 900 mm \(antes 800\)/);
  await h.page.waitForTimeout(300);
  assert.notEqual(await h.page.textContent("#price-total"), before);
});

test("lo que no cabe no cambia nada; lo que no se entiende ofrece pasarlo a la IA", async ({ h, app }) => {
  await h.pick("Biblioteca");
  const offset = app.readWorld().items.find((i) => i.id === "biblioteca").offset;
  assert.match(await h.say("muévelo 5 m a la derecha"), /No cabe/);
  assert.equal(app.readWorld().items.find((i) => i.id === "biblioteca").offset, offset);
  assert.match(await h.say("píntalo de azul petróleo"), /No entendí/);
  assert.equal(await h.page.locator("#copy-ai").count(), 1);
});

test("deshacer restaura el estado anterior", async ({ h, app }) => {
  await h.pick("Biblioteca");
  await h.say("quítalo");
  assert.equal(app.readWorld().items.some((i) => i.id === "biblioteca"), false);
  await h.page.click("#undo");
  await h.page.waitForTimeout(300);
  assert.equal(app.readWorld().items.some((i) => i.id === "biblioteca"), true);
});

test("un cambio externo al archivo (la IA por MCP) aparece solo", async ({ h, app }) => {
  const w = app.readWorld();
  w.items.push({ id: "estante-ia", name: "Estante IA", roomId: "cocina", kind: "cabinet", params: { width: 600, height: 900, depth: 300, shelves: 2 }, wall: "east", offset: 500, elevation: 0 });
  app.writeWorld(w);
  await h.page.waitForFunction("window.__handy.getWorld().items.some(i => i.id === 'estante-ia')", null, { timeout: 8000 });
  assert.equal(await h.page.locator(".node", { hasText: "Estante IA" }).count(), 1);
});

test("habitaciones contiguas: comparten muro y la puerta entre ellas se ve desde las dos", async ({ h, app }) => {
  await h.page.evaluate("window.__handy.select({ kind: 'world' })");
  assert.match(await h.say("baño de 1,5 x 2,2 al sur de la cocina"), /Baño: 1500 x 2200 x 2400 mm, al sur de Cocina, compartiendo su muro sur/);
  const bano = () => app.readWorld().rooms.find((r) => r.id === "bano");
  assert.equal(bano().wallThickness.north, 0);
  assert.equal(await h.page.locator(".node", { hasText: "Muro norte · con Cocina" }).count(), 1);
  // La vista se reencuadra sola: el baño nuevo queda dentro de la pantalla.
  await h.page.evaluate("window.__handy.select({ kind: 'room', roomId: 'bano' })");
  const labels = await h.page.locator("#dims .dim").evaluateAll((els) => els.filter((e) => e.style.display !== "none").length);
  assert.ok(labels >= 2, "las cotas del baño deberían verse en pantalla");
  await h.pick("Muro norte · con Cocina");
  assert.match(await h.page.textContent("#props"), /Compartido conCocina/);
  assert.match(await h.say("puerta de 70 x 205 a 30 cm de la derecha"), /Puerta de 700 x 2050 mm en el muro norte, a 500 mm de la izquierda/);
  assert.equal(bano().openings.length, 1);
  // Desde la cocina, el mismo muro pierde ese tramo: antes ofrecía de 0 a 1.800 y ahora la puerta empieza en 1.600.
  await h.pick("Muro sur · con Baño");
  assert.match(await h.page.textContent("#props"), /Tramos libres0–1\.600/);
});

test("sin nada seleccionado se crea una habitación", async ({ h }) => {
  await h.page.evaluate("window.__handy.select({ kind: 'world' })");
  assert.match(await h.say("estudio de 3 x 2,5 m"), /Estudio: 3000 x 2500/);
  assert.equal((await h.world()).rooms.length, 3);
});

test("exporta a Blender un glTF válido en estructura", async ({ h }) => {
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#export-gltf")]);
  const gltf = JSON.parse(readFileSync(await download.path(), "utf8"));
  assert.equal(gltf.asset.version, "2.0");
  assert.ok(gltf.nodes.some((n) => n.name === "Dormitorio"));
});

test("closet con divisiones, barra y cajones desde una frase, y se edita por partes", async ({ h, app }) => {
  await h.pick("Muro sur", 0);
  const msg = await h.say("closet de 180 x 220 x 60 con 2 divisiones, barra y 3 cajones, pegado a la derecha");
  assert.match(msg, /Closet de 1800 x 2200 x 600 mm/);
  const closet = () => app.readWorld().items.find((i) => i.id === "closet");
  assert.deepEqual({ dividers: closet().params.dividers, drawers: closet().params.drawers, bar: closet().params.hangingBar }, { dividers: 2, drawers: 3, bar: true });
  const props = await h.page.textContent("#props");
  assert.match(props, /Divisiones2 · 3 cuerpos/);
  assert.match(props, /Cajones3 de 200 mm/);
  assert.match(await h.say("agrega un cajón"), /4 cajón/);
  assert.match(await h.say("quita la barra"), /sin barra/);
  assert.ok(closet(), "quitar la barra no debe borrar el mueble");
  assert.match(await h.say("3 puertas"), /2 por cuerpo/);
  assert.match(await h.say("6 puertas"), /6 puerta/);
});

test("estructura de tubo: mesa con barras, peso y precio; se edita y entra al despiece", async ({ h, app }) => {
  await h.pick("Muro sur", 1);
  const msg = await h.say("mesa de tubo de 120 x 75 x 60 pegada a la izquierda");
  assert.match(msg, /Mesa de tubo de 1200 x 750 x 600 mm en tubo-40x40x1\.5, \d+,\d kg de acero/);
  const item = () => app.readWorld().items.find((i) => i.id === "mesa-de-tubo");
  assert.equal(item().kind, "frame");
  const props = await h.page.textContent("#props");
  assert.match(props, /Barras de 6 m2 · sobra \d+ %/);
  assert.match(props, /Uniones16 · soldadas/);
  assert.match(await h.say("tubo de 50"), /tubo-50x50x2/);
  assert.match(await h.say("agrega un cajón"), /estructura de tubo/);
  assert.equal(item().frame.profileId, "tubo-50x50x2");
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#export-cut")]);
  const html = readFileSync(await download.path(), "utf8");
  assert.match(html, /Perfiles metálicos/);
  assert.match(html, /Mesa de tubo · Pata/);
});

test("orden sobre una habitación: piso con cajas, pega y boquilla, sumado al precio", async ({ h, app }) => {
  const before = await h.page.textContent("#price-total");
  await h.pick("Cocina");
  const msg = await h.say("piso de porcelanato 60 x 60");
  assert.match(msg, /porcelanato 600 x 600 mm.*Necesitas \d+ piezas.*pega flexible para porcelanato.*boquilla/);
  assert.equal(app.readWorld().rooms[1].floor.tileWidth, 600);
  await h.page.waitForTimeout(300);
  assert.notEqual(await h.page.textContent("#price-total"), before);
  const props = await h.page.textContent("#props");
  assert.match(props, /Comprar\d+ piezas/);
  assert.match(props, /Cajas\d+ de 4 piezas/); // la presentación de la tienda, igual que en el precio
  assert.match(props, /Boquilla/);
  assert.match(await h.page.textContent("#price-sub"), /1 piso/);
  assert.match(await h.say("trabado a un tercio"), /trabado/);
  assert.match(await h.say("quita el piso"), /sin piso/);
  assert.equal(app.readWorld().rooms[1].floor, undefined);
});

test("cotas: al seleccionar un mueble aparecen su ancho, su alto y los espacios a cada lado", async ({ h }) => {
  await h.pick("Biblioteca");
  const labels = await h.page.evaluate("window.__handy.dimLabels()");
  // Biblioteca de 900 x 1800 en el muro oeste (3200), de 400 a 1300.
  assert.deepEqual(labels, ["400", "900", "1.900", "1.800"]);
  await h.pick("Muro norte", 0);
  assert.deepEqual(await h.page.evaluate("window.__handy.dimLabels()"), ["3.600", "2.400"]);
});

test("arrastrar un mueble seleccionado lo mueve por su muro, se guarda y se deshace", async ({ h, app }) => {
  const offset = () => app.readWorld().items.find((i) => i.id === "biblioteca").offset;
  await h.pick("Biblioteca");
  const start = offset();
  const p = await h.page.evaluate("window.__handy.selectionScreen()");
  await h.page.mouse.move(p.x, p.y);
  await h.page.mouse.down();
  for (let i = 1; i <= 8; i++) await h.page.mouse.move(p.x + i * 12, p.y - i * 5);
  await h.page.mouse.up();
  await h.page.waitForTimeout(400);
  const moved = offset();
  assert.notEqual(moved, start, "el mueble no se movió");
  assert.equal(moved % 10, 0, "la posición debe quedar en la rejilla de 10 mm");
  assert.match(await h.page.textContent("#toast"), /Biblioteca: de [\d.]+ a [\d.]+ mm en el muro oeste/);
  assert.equal((await h.page.evaluate("window.__handy.dimLabels()"))[0], moved.toLocaleString("es-CO"));
  await h.page.click("#undo");
  await h.page.waitForTimeout(300);
  assert.equal(offset(), start);
});

test("un clic sin arrastrar no mueve nada, y arrastrar lo no seleccionado gira la vista", async ({ h, app }) => {
  const before = JSON.stringify(app.readWorld().items);
  await h.pick("Biblioteca");
  const p = await h.page.evaluate("window.__handy.selectionScreen()");
  await h.page.mouse.click(p.x, p.y);
  await h.page.evaluate("window.__handy.select({ kind: 'world' })");
  await h.page.mouse.move(p.x, p.y);
  await h.page.mouse.down();
  for (let i = 1; i <= 6; i++) await h.page.mouse.move(p.x + i * 15, p.y);
  await h.page.mouse.up();
  await h.page.waitForTimeout(300);
  assert.equal(JSON.stringify(app.readWorld().items), before);
});

test("las manijas cambian ancho y alto; lo que no cabe se queda en la última medida válida", async ({ h, app }) => {
  const params = () => app.readWorld().items.find((i) => i.id === "biblioteca").params;
  await h.pick("Biblioteca");
  const w0 = params().width, h0 = params().height;
  let p = await h.page.evaluate("window.__handy.handleScreen('width')");
  await h.page.mouse.move(p.x, p.y);
  await h.page.mouse.down();
  for (let i = 1; i <= 8; i++) await h.page.mouse.move(p.x + i * 8, p.y - i * 3);
  await h.page.mouse.up();
  await h.page.waitForTimeout(400);
  assert.notEqual(params().width, w0, "el ancho no cambió");
  assert.match(await h.page.textContent("#toast"), /Biblioteca: ancho [\d.]+ mm/);
  p = await h.page.evaluate("window.__handy.handleScreen('height')");
  await h.page.mouse.move(p.x, p.y);
  await h.page.mouse.down();
  for (let i = 1; i <= 30; i++) await h.page.mouse.move(p.x, p.y - i * 15);
  await h.page.mouse.up();
  await h.page.waitForTimeout(400);
  assert.ok(params().height > h0, "el alto no creció");
  assert.ok(params().height <= 2400, "el mueble no puede pasar del techo");
});

test("flechas mueven 10 mm y con Mayús 100; Esc cancela un arrastre", async ({ h, app }) => {
  const offset = () => app.readWorld().items.find((i) => i.id === "biblioteca").offset;
  await h.pick("Biblioteca");
  const start = offset();
  await h.page.keyboard.press("ArrowRight");
  await h.page.waitForTimeout(250);
  assert.equal(offset(), start + 10);
  await h.page.keyboard.press("Shift+ArrowLeft");
  await h.page.waitForTimeout(250);
  assert.equal(offset(), start - 90);
  const p = await h.page.evaluate("window.__handy.selectionScreen()");
  await h.page.mouse.move(p.x, p.y);
  await h.page.mouse.down();
  for (let i = 1; i <= 6; i++) await h.page.mouse.move(p.x + i * 12, p.y - i * 5);
  await h.page.keyboard.press("Escape");
  await h.page.mouse.up();
  await h.page.waitForTimeout(300);
  assert.equal(offset(), start - 90);
});

test("mueble suelto: se pide con la habitación seleccionada, se aleja, se gira y se arrastra hacia adentro", async ({ h }) => {
  const rooms = (await h.world()).rooms;
  // La habitación más grande, para que haya dónde ponerlo.
  const room = rooms.slice().sort((a, b) => b.width * b.depth - a.width * a.depth)[0];
  await h.page.evaluate((id) => window.__handy.select({ kind: "room", roomId: id }), room.id);
  const made = await h.say("mesa de tubo de 100 x 75 x 60");
  assert.match(made, /a \d+ mm del muro norte de .* y a \d+ mm de su izquierda, mirando al sur/);
  const sel = await h.selection();
  assert.equal(sel.kind, "item");
  const item = async () => (await h.world()).items.find((i) => i.id === sel.itemId);
  const start = await item();
  assert.equal(start.gap, Math.round((room.depth - 600) / 2));
  assert.equal(start.offset, Math.round((room.width - 1000) / 2));
  assert.match(await h.page.textContent("#props"), /Separado del muro/);
  // Cotas: además del ancho y los lados, la distancia a su muro y al de enfrente.
  assert.ok((await h.page.locator(".dim").count()) >= 5);

  // Teclado: arriba y abajo lo alejan y lo acercan; R lo gira sin moverlo de sitio.
  await h.page.locator("#view canvas").focus().catch(() => {});
  await h.page.keyboard.press("ArrowUp");
  await h.page.waitForFunction((g) => window.__handy.getWorld().items.some((i) => i.gap === g), start.gap + 10);
  await h.page.keyboard.press("Shift+ArrowDown");
  await h.page.waitForFunction((g) => window.__handy.getWorld().items.some((i) => i.gap === g), start.gap - 90);
  await h.page.keyboard.press("r");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.find((i) => i.id === id).wall === "east", sel.itemId);
  await h.page.keyboard.press("r"); await h.page.keyboard.press("r"); await h.page.keyboard.press("r");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.find((i) => i.id === id).wall === "north", sel.itemId);

  // Arrastrar hacia adentro del cuarto lo aleja del muro. La dirección en pantalla se mide moviéndolo con una orden.
  const screen = () => h.page.evaluate(() => window.__handy.selectionScreen());
  const p0 = await screen();
  await h.say("aléjalo 30 cm");
  const p1 = await screen();
  await h.say("acércalo 30 cm");
  const before = (await item()).gap;
  const a = p0, dx = p1.x - p0.x, dy = p1.y - p0.y;
  assert.ok(Math.hypot(dx, dy) > 4, "alejar el mueble debe moverlo en pantalla");
  await h.page.mouse.move(a.x, a.y);
  await h.page.mouse.down();
  for (let i = 1; i <= 8; i++) await h.page.mouse.move(a.x + (dx * i) / 8, a.y + (dy * i) / 8);
  await h.page.mouse.up();
  await h.page.waitForTimeout(300);
  const after = (await item()).gap;
  assert.ok(after - before > 120 && after - before < 600, `arrastrar hacia adentro debía alejarlo unos 300 mm y cambió ${after - before}`);

  // Con palabras: pegarlo al muro, pasarlo a otro, y lo que no cabe no cambia nada.
  assert.match(await h.say("pégalo al muro"), /pegado al muro norte/);
  assert.equal((await item()).gap, undefined);
  assert.match(await h.say("pásalo al muro sur"), /contra el muro sur/);
  assert.match(await h.say("sepáralo 20 m"), /No cabe/);
  assert.equal((await item()).wall, "south");
  await h.say("quítalo");
  assert.equal((await h.world()).items.some((i) => i.id === sel.itemId), false);
});

test("habitación en L y columnas: se crean con palabras, se seleccionan en 3D, se mueven y estorban a los muebles", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("bodega de 5 x 4 m"), /Bodega/);
  const room = (await h.world()).rooms.find((r) => r.name === "Bodega");
  const selRoom = () => h.page.evaluate((id) => window.__handy.select({ kind: "room", roomId: id }), room.id);
  const blocks = async () => (await h.world()).rooms.find((r) => r.id === room.id).blocks ?? [];

  // Cerrar una esquina la vuelve una L: el piso libre baja de 20 a 17 m².
  await selRoom();
  assert.match(await h.say("recorta la esquina noreste 2 x 1,5 m"), /Esquina cerrada de 2000 x 1500 mm, hasta el techo.* queda con 17,0 m² de piso/);
  assert.deepEqual(await h.selection(), { kind: "block", roomId: room.id, blockId: "esquina-cerrada" });
  assert.match(await h.page.textContent("#props"), /Al muro sur/);
  assert.equal(await h.page.locator(".node", { hasText: "Esquina cerrada" }).count(), 1);
  await selRoom();
  assert.match(await h.page.textContent("#props"), /Piso libre\s*17,0 m²/);

  // Una columna, puesta por distancias a dos muros; las flechas la mueven por puntos cardinales.
  assert.match(await h.say("columna de 30 x 30 a 2 m del muro oeste y 2 m del muro norte"), /Columna de 300 x 300 mm/);
  assert.equal((await h.selection()).blockId, "columna");
  assert.ok((await h.page.locator(".dim").count()) >= 6);
  await h.page.keyboard.press("ArrowRight");
  await h.page.keyboard.press("Shift+ArrowDown");
  await h.page.waitForFunction((id) => { const b = window.__handy.getWorld().rooms.find((r) => r.id === id).blocks.find((x) => x.id === "columna"); return b.x === 2010 && b.z === 2100; }, room.id);
  assert.match(await h.say("muévela 9 m al este"), /No cabe/);

  // Se puede seleccionar con un clic en la vista 3D.
  await h.page.click("#frame");
  await h.page.waitForTimeout(400);
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.ok(await h.clickUntil((s) => s.kind === "block"), "ningún clic en la vista dio con una columna o esquina");

  // Un mueble que se mete en la esquina cerrada se avisa; el piso descuenta lo que no es piso.
  await h.page.evaluate((id) => window.__handy.select({ kind: "wall", roomId: id, wall: "north" }), room.id);
  assert.match(await h.say("armario de 80 x 200 x 50 a 2,6 m de la izquierda"), /Armario de 800/);
  const item = await h.selection();
  await h.page.waitForFunction(() => /se mete en Esquina cerrada/.test(document.getElementById("issues").textContent + document.getElementById("props").textContent));
  await h.say("quítalo");
  await selRoom();
  const floor = await h.say("piso de porcelanato 50 x 50");
  assert.match(floor, /Necesitas \d+ piezas/);
  const area = await h.page.evaluate((id) => { const w = window.__handy.getWorld(); const r = w.rooms.find((x) => x.id === id); return r.width * r.depth - r.blocks.reduce((a, b) => a + b.width * b.depth, 0); }, room.id);
  assert.equal(area, 5000 * 4000 - 2000 * 1500 - 300 * 300);
  await h.say("quita el piso");

  // Quitar la columna devuelve la selección a la habitación.
  // Se escoge en la lista lateral: con el cursor en la barra de órdenes, Supr borra texto y no la columna.
  await h.pick("Columna");
  assert.equal((await h.selection()).blockId, "columna");
  await h.page.keyboard.press("Delete");
  await h.page.waitForFunction((id) => window.__handy.getWorld().rooms.find((r) => r.id === id).blocks.length === 1, room.id);
  assert.equal((await h.selection()).kind, "room");
  assert.equal((await blocks()).length, 1);
  assert.ok(item.itemId);
});

test("electricidad: tomas, interruptores y luces con palabras, franjas de no perforar, avisos y costo", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("estudio de 4 x 3 m"), /Estudio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Estudio");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const points = async () => (await h.world()).rooms.find((r) => r.id === room.id).points ?? [];

  // Una toma en un muro: sale a 300 mm del piso, queda seleccionada y aparece su franja.
  await sel({ kind: "wall", roomId: room.id, wall: "north" });
  assert.equal(await h.say("toma a 1 m de la izquierda"), "Toma en el muro norte, a 1000 mm de la izquierda y 300 mm del piso.");
  assert.deepEqual(await h.selection(), { kind: "point", roomId: room.id, pointId: "toma" });
  assert.equal(await h.page.evaluate(() => window.__handy.bands()), 1);
  assert.match(await h.page.textContent("#props"), /Del piso\s*300 mm/);
  assert.match(await h.page.textContent("#props"), /suele subir o bajar la tubería/);
  await h.page.keyboard.press("ArrowUp");
  await h.page.keyboard.press("Shift+ArrowRight");
  await h.page.waitForFunction((id) => { const p = window.__handy.getWorld().rooms.find((r) => r.id === id).points[0]; return p.height === 310 && p.offset === 1100; }, room.id);

  // Luces y tomas repartidas, con la habitación seleccionada.
  await sel({ kind: "room", roomId: room.id });
  assert.match(await h.say("2 luces"), /2 luces en el techo de Estudio/);
  await sel({ kind: "room", roomId: room.id });
  assert.match(await h.say("reparte las tomas"), /toma\(s\) repartidas en Estudio a 300 mm del piso/);
  const all = await points();
  assert.equal(all.filter((p) => p.kind === "light").length, 2);
  assert.ok(all.filter((p) => p.kind === "outlet").length >= 4);
  assert.ok((await h.page.evaluate(() => window.__handy.bands())) >= 4);
  await h.page.waitForFunction(() => /punto\(s\) de instalación/.test(document.getElementById("price-sub").textContent));
  await h.page.hover("#price");
  await h.page.waitForFunction(() => /Eléctrico/.test(document.getElementById("price-pop").textContent));
  assert.match(await h.page.textContent("#price-pop"), /Estudio · Tubería conduit/);
  await h.page.mouse.move(5, 300);

  // Un mueble colgado sobre la vertical de la toma: aviso de no perforar ahí.
  await sel({ kind: "wall", roomId: room.id, wall: "north" });
  assert.match(await h.say("alacena de 80 x 70 x 30 a 70 cm de la izquierda a 1,5 m del piso"), /Alacena de 800/);
  await h.page.waitForFunction(() => /suele pasar la tubería/.test(document.getElementById("props").textContent + document.getElementById("issues").textContent));
  await h.say("quítalo");

  // Los puntos se seleccionan con un clic en la vista y aparecen en la lista bajo su muro.
  await h.page.click("#frame");
  await h.page.waitForTimeout(400);
  await sel({ kind: "world" });
  // Se escoge una toma del muro que queda al fondo de la vista, para que nada la tape.
  const visible = (await points()).find((p) => p.kind === "outlet" && p.wall === "north");
  const at = await h.page.evaluate(([r, id]) => window.__handy.pointScreen(r, id), [room.id, visible.id]);
  await h.page.mouse.click(at.x, at.y);
  assert.deepEqual(await h.selection(), { kind: "point", roomId: room.id, pointId: visible.id });
  assert.ok((await h.page.locator(".node", { hasText: "Toma" }).count()) >= 4);

  // Se quitan uno por uno; sin puntos, el presupuesto vuelve a no tener grupo eléctrico.
  for (const p of await points()) { await sel({ kind: "point", roomId: room.id, pointId: p.id }); await h.say("quítala"); }
  assert.equal((await points()).length, 0);
  await h.page.waitForFunction(() => window.__handy.getQuote() && window.__handy.getQuote().groups.electrical === 0);
});

test("sol: pide el lugar, pinta dónde entra por las ventanas y cambia con la hora, la fecha y la orientación", async ({ h }) => {
  const sun = () => h.page.evaluate(() => window.__handy.sun());
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  // Sin lugar no hay sol: lo pide.
  await h.page.click("#sun-toggle");
  await h.page.waitForFunction(() => /dime dónde está la casa/.test(document.getElementById("toast").textContent));
  assert.equal((await sun()).view, null);
  assert.match(await h.say("estamos en Bogotá"), /Lugar: Bogotá/);
  assert.equal((await h.world()).site.place, "Bogotá");

  // Una ventana al este en una habitación nueva y sola: a las 8 de la mañana le entra sol; a las 4 de la tarde no.
  assert.match(await h.say("solar de 4 x 3 m"), /Solar/);
  const room = (await h.world()).rooms.find((r) => r.name === "Solar");
  const others = (await h.world()).rooms.filter((r) => r.id !== room.id).flatMap((r) => r.openings.filter((o) => o.type === "window")).length;
  await h.page.evaluate((id) => window.__handy.select({ kind: "wall", roomId: id, wall: "east" }), room.id);
  assert.match(await h.say("ventana de 120 x 100 centrada, antepecho 100"), /Ventana de 1200 x 1000/);
  assert.match(await h.say("sol el 21 de marzo a las 8 de la mañana"), /Sol a \d+° de altura, viene del este/);
  let s = await sun();
  assert.deepEqual([s.view.date.slice(5), s.view.minutes], ["03-21", 480]);
  assert.ok(s.patches >= 1, "a las 8 debía entrar sol por la ventana del este");
  assert.equal(await h.page.locator("#sunbar").isVisible(), true);
  assert.match(await h.page.textContent("#sun-label"), /Bogotá · 21 mar · 8:00 a\. m\./);
  const morning = s.patches;

  // El control de hora mueve el sol: a las 4 de la tarde esa ventana ya no recibe.
  await h.page.fill("#sun-time", "960");
  s = await sun();
  assert.equal(s.view.minutes, 960);
  assert.ok(s.patches <= morning - 1 + others, "la ventana del este no debía recibir sol en la tarde");
  // Girar la casa media vuelta deja esa ventana mirando al oeste: ahora recibe el sol de la tarde.
  assert.match(await h.say("el muro norte mira al sur"), /mira al sur \(180°\)/);
  s = await sun();
  assert.ok(s.patches >= 1);
  await h.page.evaluate((id) => window.__handy.select({ kind: "room", roomId: id }), room.id);
  assert.match(await h.page.textContent("#props"), /Sol · ventana oeste\s*jun \d+(,\d)? h · mar \d+(,\d)? h · dic \d+(,\d)? h/);

  // Fechas de referencia, noche y apagado.
  await h.page.click('[data-sun-date="12-21"]');
  assert.equal((await sun()).view.date.slice(5), "12-21");
  assert.match(await h.say("sol a las 11 de la noche"), /Es de noche a esa hora/);
  assert.equal((await sun()).patches, 0);
  await h.say("quita el sol");
  assert.equal((await sun()).view, null);
  assert.equal(await h.page.locator("#sunbar").isVisible(), false);
  await h.say("el muro norte mira al norte");
});

test("cubierta y esquinas redondeadas: se piden con palabras, se dibujan curvas y el despiece trae la plantilla", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("comedor de 5 x 4 m"), /Comedor/);
  const room = (await h.world()).rooms.find((r) => r.name === "Comedor");
  const selRoom = () => h.page.evaluate((id) => window.__handy.select({ kind: "room", roomId: id }), room.id);
  const rounded = () => h.page.evaluate(() => window.__handy.rounded());

  // Una isla suelta con esquinas redondeadas: lleva cubierta y se redondean las cuatro.
  await selRoom();
  assert.match(await h.say("isla de 180 x 90 x 60 con 4 cajones y esquinas redondeadas"), /Isla de 1800 x 900 x 600 mm/);
  const isla = await h.selection();
  const params = async () => (await h.world()).items.find((i) => i.id === isla.itemId).params;
  assert.deepEqual((await params()).countertop, { cornerRadius: 50, roundAll: true });
  let r = await rounded();
  assert.equal(r.length, 1);
  assert.equal(r[0].radius, 50);
  // Una pieza curva tiene muchos más vértices que una caja.
  assert.ok(r[0].vertices > 100, `la cubierta debía dibujarse curva y tiene ${r[0].vertices} vértices`);

  assert.match(await h.say("radio 10 cm"), /las 4 esquinas redondeadas a R100 mm\. El despiece trae la plantilla/);
  assert.equal((await rounded())[0].radius, 100);
  assert.match(await h.say("radio 2 m"), /no cabe/);
  assert.equal((await params()).countertop.cornerRadius, 100);
  assert.match(await h.say("esquinas rectas"), /con esquinas rectas/);
  assert.equal((await rounded()).length, 0);
  assert.match(await h.say("esquinas redondeadas 6 cm"), /R60 mm/);

  // El despiece la pide rectangular y trae la plantilla a tamaño real.
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#export-cut")]);
  const html = readFileSync(await download.path(), "utf8");
  assert.match(html, /Isla · Cubierta<\/strong>|<strong>Isla · Cubierta|Cubierta<\/strong>: las 4 esquinas a R60 mm/);
  assert.match(html, /Plantilla R60 mm, tamaño real/);
  const doc = await h.page.context().newPage();
  await doc.setContent(html);
  const size = await doc.evaluate(() => { const svg = [...document.querySelectorAll("svg")].at(-1); return [svg.getAttribute("width"), svg.getAttribute("height")]; });
  assert.match(size[0], /^\d+mm$/);
  await doc.close();

  // Una mesa de tubo también: su cubierta sale con las cuatro esquinas curvas.
  await selRoom();
  assert.match(await h.say("mesa de tubo de 140 x 75 x 70 con esquinas redondeadas contra el muro sur"), /Mesa de tubo de 1400/);
  const mesa = await h.selection();
  assert.equal((await rounded()).length, 2);
  await h.say("quítalo");
  await h.page.evaluate((id) => window.__handy.select({ kind: "item", itemId: id }), isla.itemId);
  await h.say("quítalo");
  assert.equal((await rounded()).length, 0);
  assert.ok(mesa.itemId);
});

test("agua, desagüe y gas: el punto de un aparato, el aviso de cajones contra el sifón y su costo aparte", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("taller de 4 x 3 m"), /Taller/);
  const room = (await h.world()).rooms.find((r) => r.name === "Taller");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const points = async () => (await h.world()).rooms.find((r) => r.id === room.id).points ?? [];
  const warnings = () => h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent);

  // El punto de lavaplatos trae agua y desagüe a sus alturas, y cada uno su franja de no perforar.
  await sel(north);
  assert.match(await h.say("punto de lavaplatos a 1,5 m de la izquierda"), /Lavaplatos en el muro norte, con eje a 1500 mm de la izquierda: agua · lavaplatos a 1400 mm de la izquierda y 550 mm del piso; desagüe · lavaplatos a 1500 mm de la izquierda y 500 mm del piso/);
  assert.deepEqual((await points()).map((p) => [p.kind, p.height]), [["water", 550], ["drain", 500]]);
  assert.equal(await h.page.evaluate(() => window.__handy.bands()), 2);
  assert.match(await h.page.textContent("#props"), /Tipo\s*desagüe/);

  // Una cajonera delante choca con el sifón; un gabinete de puertas no.
  await sel(north);
  assert.match(await h.say("cajonera de 80 x 90 x 60 a 1,1 m de la izquierda"), /Cajonera de 800/);
  await h.page.waitForFunction(() => /chocan con el sifón/.test(document.getElementById("props").textContent + document.getElementById("issues").textContent));
  await h.say("quítalo");
  await sel(north);
  assert.match(await h.say("gabinete de 80 x 90 x 60 con 2 puertas a 1,1 m de la izquierda"), /Gabinete de 800/);
  await h.page.waitForTimeout(300);
  assert.doesNotMatch(await warnings(), /sifón/);
  const cabinet = await h.selection();

  // Punto de gas, y el presupuesto con su grupo aparte.
  await sel(north);
  assert.match(await h.say("punto de gas a 50 cm de la derecha"), /punto de gas a 3500 mm de la izquierda y 700 mm del piso/);
  await h.page.waitForFunction(() => /punto\(s\) de instalación/.test(document.getElementById("price-sub").textContent));
  await h.page.hover("#price");
  await h.page.waitForFunction(() => /Agua y gas/.test(document.getElementById("price-pop").textContent));
  assert.match(await h.page.textContent("#price-pop"), /Taller · Sifón y desagüe/);
  await h.page.mouse.move(5, 300);
  // Con la habitación seleccionada, pide un muro.
  await sel({ kind: "room", roomId: room.id });
  assert.match(await h.say("punto de lavadora"), /haz clic en el muro/);

  for (const p of await points()) { await sel({ kind: "point", roomId: room.id, pointId: p.id }); await h.say("quítala"); }
  await sel(cabinet); await h.say("quítalo");
  assert.equal((await points()).length, 0);
});

test("cocina por módulos: se pide sobre un muro y sale acomodada al lavaplatos y a la estufa, con mesón corrido", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m"), /Cocineta/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await sel(north); await h.say("punto de gas a 1,1 m de la derecha");

  await sel(north);
  const said = await h.say("cocina");
  assert.match(said, /Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo\(s\) con mesón corrido y \d+ alto\(s\)/);
  assert.match(said, /Bajos: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 500 · Cajonera de cocina 500 · Bajo estufa 600 · Bajo 3 800/);
  const items = await mine();
  const bases = items.filter((i) => i.elevation === 0).sort((a, b) => a.offset - b.offset);
  assert.equal(bases.length, 6);
  assert.deepEqual(bases.map((b) => !!b.params.countertop), [true, false, false, false, false, false]);
  assert.equal(bases[0].params.countertop.span, 4000);
  assert.ok(items.some((i) => i.elevation === 1500));
  // Queda seleccionado el primer módulo, listo para ajustar; cada uno aparece en la lista.
  assert.equal((await h.selection()).itemId, bases[0].id);
  assert.equal(await h.page.locator(".node", { hasText: "Bajo lavaplatos" }).count(), 1);
  // Ningún aviso de cajones contra el sifón ni de gas encerrado.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForTimeout(300);
  assert.doesNotMatch(await h.page.textContent("#props"), /sifón|queda dentro de/);

  // Deshacer quita la cocina entera de un golpe.
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  for (const p of (await h.world()).rooms.find((r) => r.id === room.id).points ?? []) { await sel({ kind: "point", roomId: room.id, pointId: p.id }); await h.say("quítala"); }
});

test("cocina con electrodomésticos: reserva sitio para nevera, lavavajillas y horno, el mensaje largo se queda hasta cerrarlo y Deshacer quita todo", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  // Al oeste de la casa: así el muro que comparte con la vecina no tapa la nevera en el encuadre inicial.
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const shown = () => h.page.evaluate(() => document.getElementById("toast").classList.contains("show"));
  // Cierra el aviso anterior, para que la respuesta que se lea sea la de la orden siguiente.
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await sel(north); await h.say("punto de gas a 1,1 m de la derecha");

  // La orden está entre los ejemplos del muro.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: "cocina con nevera y lavavajillas" }).count(), 1);
  const said = await h.say("cocina con nevera y lavavajillas");
  const since = Date.now();
  // Con nevera y altos sale además el mueble puente, que cuenta entre los altos.
  assert.match(said, /^Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo\(s\) con mesón corrido, 2 electrodoméstico\(s\) y 5 alto\(s\)\. De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800\./);
  assert.match(said, /Falta por conectar: Nevera \(una toma eléctrica\); Lavavajillas \(una toma eléctrica\)\. Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final\.$/);
  let items = await mine();
  assert.equal(items.length, 11);
  assert.deepEqual(items.filter((i) => i.kind === "appliance").map((a) => [a.name, a.appliance.type, a.offset, a.params.width]), [["Nevera", "fridge", 25, 700], ["Lavavajillas", "dishwasher", 1675, 600]]);
  // Queda seleccionado el primer mueble, no un aparato; los aparatos salen en la lista bajo su muro.
  const first = await h.selection();
  assert.equal(items.find((i) => i.id === first.itemId)?.name, "Bajo lavaplatos");
  // Con mayúscula: "Puente nevera" es otro renglón, el del mueble que va sobre ella.
  assert.equal(await h.page.locator(".node", { hasText: /Nevera/ }).count(), 1);
  assert.equal(await h.page.locator(".node", { hasText: "Puente nevera" }).count(), 1);
  assert.equal(await h.page.locator(".node", { hasText: "Lavavajillas" }).count(), 1);
  // Avisos: faltan las tomas, y nada se solapa ni abre contra un aparato.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForFunction(() => /Nevera no tiene una toma eléctrica/.test(document.getElementById("props").textContent));
  assert.doesNotMatch(await h.page.textContent("#props"), /se solapan|choca con (Nevera|Lavavajillas|Bajo|Cajonera|Alto)|sifón|queda dentro de/);

  // El mensaje pasa de mil letras: sigue a la vista pasados los 5 segundos de un aviso corto, y un clic lo cierra.
  assert.ok(said.length > 800, `el mensaje debía ser largo y mide ${said.length}`);
  await h.page.waitForTimeout(Math.max(0, since + 5400 - Date.now()));
  assert.equal(await shown(), true, "el mensaje largo se borró a los 5 segundos");
  await h.page.click("#toast");
  assert.equal(await shown(), false);

  // Con un mueble de la cocina seleccionado, una toma escrita ahí no lo mueve: dice que va en el muro.
  await sel(first);
  assert.match(await h.say("toma a 40 cm de la izquierda"), /^Eso va en el muro, no en Bajo lavaplatos: haz clic en el muro norte y escríbelo otra vez\.$/);
  assert.deepEqual((await mine()).map((i) => [i.id, i.offset]), items.map((i) => [i.id, i.offset]));
  assert.equal(((await h.world()).rooms.find((r) => r.id === room.id).points ?? []).filter((p) => p.kind === "outlet").length, 0);
  await hush();

  // Deshacer con el mueble recién creado seleccionado: se van muebles y aparatos de un golpe y queda seleccionado su muro.
  const emptied = () => h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  await sel(first);
  await h.page.click("#undo");
  await emptied();
  await h.page.waitForFunction(() => /Deshecho/.test(document.getElementById("toast").textContent));
  assert.deepEqual(await h.selection(), north);
  assert.equal(await h.page.textContent("#cmd-prefix"), "Cocineta · muro norte ›");
  assert.equal(await h.page.locator(".node", { hasText: "Nevera" }).count(), 0);

  // Lo que piden los mensajes ("deshaz, pon el punto y pide la cocina otra vez") se escribe seguido, sin más clics.
  await hush();
  assert.match(await h.say("cocina con horno"), /^Cocina de 4000 mm/);
  await h.page.click("#undo");
  await emptied();
  await hush();
  assert.match(await h.say("punto de lavadora a 30 cm de la derecha"), /^Lavadora en el muro norte, con eje a 3700 mm de la izquierda/);
  assert.equal((await h.selection()).kind, "point");
  await hush();
  assert.match(await h.say("cocina con nevera"), /^Cocina de 4000 mm en el muro norte.* Nevera 700 /);
  assert.equal((await h.selection()).kind, "item");
  // Se deja el muro como estaba: sin la cocina y sin los puntos de la lavadora.
  await h.page.click("#undo");
  await emptied();
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => !(window.__handy.getWorld().rooms.find((r) => r.id === id).points ?? []).some((p) => /lavadora/i.test(p.name)), room.id);

  // Con horno: va en su propio mueble junto a la estufa. En la vista 3D cada aparato se selecciona con un clic, también el horno dentro de "Bajo horno".
  await sel(north); await hush();
  assert.match(await h.say("cocina con nevera, lavavajillas y horno"), /3 electrodoméstico\(s\) y 5 alto\(s\)\. De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Bajo horno 600 \(con Horno\)\./);
  await h.page.click("#toast");
  items = await mine();
  assert.equal(items.length, 12);
  const oven = items.find((i) => i.name === "Horno"), housing = items.find((i) => i.name === "Bajo horno");
  assert.deepEqual([oven.kind, oven.offset - housing.offset, oven.elevation, oven.params.width, housing.params.doors], ["appliance", 18, 118, 564, 0]);
  await h.page.click("#frame");
  await h.page.waitForTimeout(400);
  for (const name of ["Nevera", "Lavavajillas", "Horno"]) {
    const target = { kind: "item", itemId: items.find((i) => i.name === name).id };
    await sel(target);
    const at = await h.page.evaluate(() => window.__handy.selectionScreen());
    await sel({ kind: "world" });
    await h.page.mouse.click(at.x, at.y);
    assert.deepEqual(await h.selection(), target, `un clic sobre ${name} en la vista debía seleccionarlo`);
  }
  assert.match(await h.page.textContent("#props"), /Electrodoméstico\s*Horno/);

  // Lo que no se entiende ofrece copiarlo para la IA: ese botón copia sin cerrar el aviso, y un clic en el texto sí lo cierra.
  await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  assert.match(await h.say("píntalo de azul petróleo"), /No entendí/);
  await h.page.evaluate(() => { const el = document.getElementById("toast"); window.__toastStates = []; new MutationObserver(() => window.__toastStates.push(el.className)).observe(el, { attributes: true, attributeFilter: ["class"] }); });
  await h.page.click("#copy-ai");
  await h.page.waitForFunction(() => /Copiado/.test(document.getElementById("toast").textContent));
  assert.match(await h.page.evaluate(() => navigator.clipboard.readText()), /sobre Horno: píntalo de azul petróleo$/);
  assert.equal((await h.page.evaluate(() => window.__toastStates)).includes(""), false, "el botón de copiar cerró el aviso");
  await h.say("píntalo de azul petróleo");
  await h.page.click("#toast", { position: { x: 10, y: 10 } });
  assert.equal(await shown(), false);

  // Deshacer se lleva también el horno y su mueble.
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
});

test("cocina con tomas: pone las de los aparatos y las del mesón, suben el precio, no queda aviso de toma faltante y Deshacer se lleva todo", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  /** La habitación tal como quedó en el archivo del mundo. */
  const onFile = () => app.readWorld().rooms.find((r) => r.id === room.id);
  const outlets = (r) => (r.points ?? []).filter((p) => p.kind === "outlet").map((p) => [p.name, p.wall, p.offset, p.height, p.gfci]);
  /** Espera a que el precio de la esquina sea el del mundo de ahora, y lo devuelve con su grupo eléctrico. */
  const priced = async () => {
    const w = await h.world();
    await h.page.waitForFunction(([items, points]) => new RegExp(`(^|\\D)${items} mueble\\(s\\).*\\D${points} punto\\(s\\) de instalación`).test(document.getElementById("price-sub").textContent), [w.items.length, w.rooms.reduce((a, r) => a + (r.points?.length ?? 0), 0)]);
    return h.page.evaluate(() => { const q = window.__handy.getQuote(); return { subtotal: q.subtotal, electrical: q.groups.electrical, shown: document.getElementById("price-total").textContent }; });
  };
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await sel(north); await h.say("punto de gas a 1,1 m de la derecha");

  // Primero la misma cocina sin tomas: dice cuáles faltan y cómo pedirlas, y da el precio con el que se compara.
  await sel(north); await hush();
  assert.match(await h.say("cocina con nevera y lavavajillas"), /Falta por conectar: Nevera \(una toma eléctrica\); Lavavajillas \(una toma eléctrica\)\. Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final\.$/);
  const plain = (await mine()).map((i) => [i.name, i.kind, i.offset, i.elevation, i.params.width]);
  assert.equal(plain.length, 11);
  assert.deepEqual(outlets(onFile()), []);
  const before = await priced();
  assert.equal(before.electrical, 0);
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);

  // La orden con tomas está entre los ejemplos del muro, y deja la misma cocina con sus tomas.
  await hush();
  assert.equal(await h.page.locator(".ex", { hasText: "cocina con nevera, lavavajillas y tomas" }).count(), 1);
  const said = await h.say("cocina con nevera, lavavajillas y tomas");
  assert.match(said, /^Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo\(s\) con mesón corrido, 2 electrodoméstico\(s\) y 5 alto\(s\)\. De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800\./);
  assert.match(said, /Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; lavavajillas a 1975 y 300; 2 sobre el mesón a 1100 del piso, a 1975 y 3675 mm\./);
  assert.doesNotMatch(said, /Falta por conectar|pídela otra vez/);
  assert.deepEqual((await mine()).map((i) => [i.name, i.kind, i.offset, i.elevation, i.params.width]), plain);
  // En el archivo del mundo: una detrás de cada aparato y dos sobre el mesón, todas con protección; los puntos de agua y de gas siguen como estaban.
  assert.deepEqual(outlets(onFile()), [["Toma · nevera", "north", 375, 1200, true], ["Toma · lavavajillas", "north", 1975, 300, true], ["Toma · mesón", "north", 1975, 1100, true], ["Toma · mesón", "north", 3675, 1100, true]]);
  assert.deepEqual(onFile().points.filter((p) => p.kind !== "outlet").map((p) => [p.kind, p.offset]), [["water", 1100], ["drain", 1200], ["gas", 2900]]);
  assert.equal(onFile().points.length, 7);
  // Se ven como cualquier otra: en la lista bajo su muro, con su franja de no perforar, y la del mesón se selecciona con un clic en la vista.
  assert.equal(await h.page.locator(".node", { hasText: "Toma · nevera" }).count(), 1);
  assert.equal(await h.page.locator(".node", { hasText: "Toma · mesón" }).count(), 2);
  await h.page.click("#toast");
  await h.page.click("#frame");
  await h.page.waitForTimeout(400);
  await sel({ kind: "world" });
  const at = await h.page.evaluate((r) => window.__handy.pointScreen(r, "toma-meson-2"), room.id);
  await h.page.mouse.click(at.x, at.y);
  assert.deepEqual(await h.selection(), { kind: "point", roomId: room.id, pointId: "toma-meson-2" });
  assert.match(await h.page.textContent("#props"), /Desde la izquierda\s*3\.675 mm\s*Del piso\s*1\.100 mm\s*Protección GFCI\s*sí/);
  assert.ok((await h.page.evaluate(() => window.__handy.bands())) >= 1);

  // El precio sube frente a la misma cocina sin tomas, y lo que sube es el grupo eléctrico.
  const after = await priced();
  assert.ok(after.electrical > 0, `el grupo eléctrico quedó en ${after.electrical}`);
  assert.ok(after.subtotal > before.subtotal, `el precio no subió: ${before.subtotal} → ${after.subtotal}`);
  assert.ok(Math.abs((after.subtotal - before.subtotal) - after.electrical) < 0.02, `la diferencia (${after.subtotal - before.subtotal}) no es el costo eléctrico (${after.electrical})`);
  assert.notEqual(after.shown, before.shown);
  await h.page.hover("#price");
  await h.page.waitForFunction(() => /Eléctrico/.test(document.getElementById("price-pop").textContent));
  assert.match(await h.page.textContent("#price-pop"), /Cocineta · Toma con protección de falla a tierra \(GFCI\) × 4/);
  await h.page.mouse.move(5, 300);

  // No queda aviso de toma faltante, ni de toma junto al gas, junto al agua o tapada.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForTimeout(300);
  const warnings = await h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent);
  assert.doesNotMatch(warnings, /no tiene una toma eléctrica|a menos de 50 cm de|falla a tierra|tapa toma/);

  // Deshacer se lleva muebles, aparatos y tomas de un golpe; los puntos de agua y de gas, que se pusieron antes, se quedan.
  // Con una de las tomas nuevas seleccionada (se les hace clic para mirarlas), queda seleccionado su muro, igual que con un mueble.
  await sel({ kind: "point", roomId: room.id, pointId: "toma-meson" });
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  await h.page.waitForFunction(() => /Deshecho/.test(document.getElementById("toast").textContent));
  assert.deepEqual(outlets((await h.world()).rooms.find((r) => r.id === room.id)), []);
  assert.deepEqual(outlets(onFile()), []);
  assert.deepEqual(onFile().points.map((p) => p.kind), ["water", "drain", "gas"]);
  assert.equal(app.readWorld().items.filter((i) => i.roomId === room.id).length, 0);
  assert.equal(await h.page.locator(".node", { hasText: "Toma · " }).count(), 0);
  assert.equal((await priced()).electrical, 0);
  assert.deepEqual(await h.selection(), north);
  assert.match(await h.page.textContent("#cmd-prefix"), /Cocineta · muro norte/);
  // Ahí mismo, la orden escrita otra vez vuelve a armar la cocina con sus tomas. Y deshacerla con un mueble seleccionado también deja el muro.
  await hush();
  assert.match(await h.say("cocina con nevera, lavavajillas y tomas"), /^Cocina de 4000 mm en el muro norte.*Tomas nuevas, con protección GFCI: nevera a 375 mm/);
  assert.equal(outlets(onFile()).length, 4);
  assert.equal((await h.selection()).kind, "item");
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  assert.deepEqual(await h.selection(), north);
  assert.deepEqual(outlets(onFile()), []);

  // Y "toma de cocina" es una toma suelta en ese muro, no otra cocina.
  await sel(north); await hush();
  assert.match(await h.say("toma de cocina a 1 m de la izquierda"), /^Toma en el muro norte, a 1000 mm de la izquierda y 300 mm del piso\./);
  assert.equal((await mine()).length, 0);
  assert.deepEqual(outlets(onFile()).map((p) => p.slice(0, 4)), [["Toma", "north", 1000, 300]]);
});

test("mueble puente: la cocina con nevera lo pone sobre ella sin tocarla, entra al precio, \"sin puente\" no lo crea y Deshacer se lo lleva", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const onFile = () => app.readWorld().items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  const emptied = () => h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  const key = (i) => [i.name, i.kind, i.offset, i.elevation, i.params.width, i.params.height];
  const isBridge = (i) => i.name === "Puente nevera";
  /** Espera a que el precio de la esquina sea el del mundo de ahora, y lo devuelve con su grupo de muebles. */
  const priced = async () => {
    const n = (await h.world()).items.length;
    await h.page.waitForFunction((items) => new RegExp(`(^|\\D)${items} mueble\\(s\\)`).test(document.getElementById("price-sub").textContent), n);
    return h.page.evaluate(() => { const q = window.__handy.getQuote(); return { subtotal: q.subtotal, furniture: q.groups.furniture }; });
  };
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await sel(north); await h.say("punto de gas a 1,1 m de la derecha");

  // "sin puente" no lo crea: queda la cocina de siempre, con sus 4 altos y el muro libre sobre la nevera. Su precio sirve de comparación.
  await sel(north); await hush();
  const off = await h.say("cocina con nevera, lavavajillas y horno, sin puente");
  assert.match(off, /3 electrodoméstico\(s\) y 4 alto\(s\)\. .*Altos: Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800\./);
  assert.doesNotMatch(off, /[Pp]uente/);
  const plain = (await mine()).map(key);
  assert.equal(plain.length, 11);
  assert.equal(onFile().some(isBridge), false);
  assert.equal(await h.page.locator(".node", { hasText: "Puente nevera" }).count(), 0);
  const before = await priced();
  await h.page.click("#undo");
  await emptied();

  // Sin decir nada, la misma cocina sale con el puente: está en el mundo, entre los altos del mensaje y con su nota.
  await hush();
  const said = await h.say("cocina con nevera, lavavajillas y horno");
  assert.match(said, /3 electrodoméstico\(s\) y 5 alto\(s\)\. .*Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800\./);
  assert.match(said, /Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre la nevera\. Mide la tuya antes de cortar: si es más alta, deshaz y pide la cocina con "nevera de 185 cm de alto" o "sin puente"\./);
  await hush();
  let items = await mine();
  assert.equal(items.length, 12);
  assert.deepEqual(items.filter((i) => !isBridge(i)).map(key), plain);
  const bridge = items.find(isBridge), fridge = items.find((i) => i.name === "Nevera");
  assert.deepEqual([bridge.kind, bridge.wall, bridge.offset, bridge.elevation, bridge.params.width, bridge.params.height, bridge.params.depth, bridge.params.doors, bridge.params.shelves], ["cabinet", "north", 0, 1800, 750, 400, 350, 2, 0]);
  // Sobre la nevera y sin tocarla: la cubre de lado a lado, le deja 50 mm de aire y su tapa llega a la de los altos.
  assert.deepEqual([fridge.offset, fridge.elevation, fridge.params.width, fridge.params.height], [25, 0, 700, 1750]);
  assert.ok(bridge.offset <= fridge.offset && bridge.offset + bridge.params.width >= fridge.offset + fridge.params.width);
  assert.equal(bridge.elevation - (fridge.elevation + fridge.params.height), 50);
  const upper = items.find((i) => i.name === "Alto 1");
  assert.equal(bridge.elevation + bridge.params.height, upper.elevation + upper.params.height);
  assert.equal(bridge.offset + bridge.params.width, upper.offset);
  assert.deepEqual(onFile().filter(isBridge).map(key), [key(bridge)]);
  // Se ve como cualquier alto: en la lista bajo su muro, y un clic sobre él en la vista lo selecciona.
  assert.equal(await h.page.locator(".node", { hasText: "Puente nevera" }).count(), 1);
  await h.page.click("#frame");
  await h.page.waitForTimeout(400);
  const target = { kind: "item", itemId: bridge.id };
  await sel(target);
  const at = await h.page.evaluate(() => window.__handy.selectionScreen());
  await sel({ kind: "world" });
  await h.page.mouse.click(at.x, at.y);
  assert.deepEqual(await h.selection(), target, "un clic sobre el puente en la vista debía seleccionarlo");
  assert.match(await h.page.textContent("#props"), /Puente nevera/);
  // No nace solapado con nada ni tapando nada.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForFunction(() => /Nevera no tiene una toma eléctrica/.test(document.getElementById("props").textContent));
  assert.doesNotMatch(await h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent), /se solapan|Puente nevera tapa|Puente nevera se mete|choca con (Nevera|Alto)/);
  // Entra al precio: la cocina cuesta más que sin él, y lo que sube son los muebles.
  const after = await priced();
  assert.ok(after.furniture > before.furniture, `los muebles no subieron: ${before.furniture} → ${after.furniture}`);
  assert.ok(Math.abs((after.subtotal - before.subtotal) - (after.furniture - before.furniture)) < 0.02, "la diferencia de precio no es la de los muebles");

  // Deshacer se lo lleva con el resto de la cocina.
  await sel(target);
  await h.page.click("#undo");
  await emptied();
  assert.equal(onFile().length, 0);
  assert.equal(await h.page.locator(".node", { hasText: "Puente nevera" }).count(), 0);
  assert.deepEqual(await h.selection(), north);

  // Con el alto de la nevera en la orden, el puente se acomoda: con 185 cm queda de 300, a 1900 del piso.
  await hush();
  assert.match(await h.say("cocina con nevera de 185 cm de alto"), /Puente nevera: queda a 1900 mm del piso, con 50 mm de aire sobre la nevera de 1850 mm\. Mide la tuya antes de cortar\./);
  items = await mine();
  assert.deepEqual(items.filter(isBridge).map((i) => [i.offset, i.elevation, i.params.height]), [[0, 1900, 300]]);
  assert.equal(items.find((i) => i.name === "Nevera").params.height, 1850);
  await h.page.click("#undo");
  await emptied();
  // Y con 190 cm ya no cabe: la cocina sale sin él y lo dice.
  await hush();
  assert.match(await h.say("cocina con nevera de 190 cm de alto"), /Puente nevera: sin poner\. La nevera llega a 1900 mm del piso y encima no quedan los 300 mm que pide el mueble\./);
  items = await mine();
  assert.equal(items.some(isBridge), false);
  assert.equal(items.find((i) => i.name === "Nevera").params.height, 1900);
  await h.page.click("#undo");
  await emptied();
});

test("cocina en L: con un muro seleccionado deja muebles en dos muros, el esquinero en la esquina, sube el precio y Deshacer se lleva los dos brazos", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 3 x 2,6 m al oeste del dormitorio"), /Cocineta: 3000 x 2600 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  /** Espera a que el precio de la esquina sea el del mundo de ahora, y lo devuelve. */
  const priced = async () => {
    const n = (await h.world()).items.length;
    await h.page.waitForFunction((items) => new RegExp(`(^|\\D)${items} mueble\\(s\\)`).test(document.getElementById("price-sub").textContent), n);
    return h.page.evaluate(() => window.__handy.getQuote().subtotal);
  };
  // El escenario de referencia: el desagüe en el norte y el gas en el este, el muro que comparte con el dormitorio.
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await sel({ kind: "wall", roomId: room.id, wall: "east" }); await h.say("punto de gas a 1,2 m de la izquierda");
  const before = await priced();

  // La orden está entre los ejemplos del muro.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: /^cocina en L$/ }).count(), 1);
  const said = await h.say("cocina en L");
  assert.match(said, /^Cocina en L de 3000 y 2600 mm, con la esquina entre el muro norte y el muro este\. Muro norte, de 0 a 3000 mm: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 400 · Bajo esquinero 1000; altos: .* Muro este, de 650 a 2600 mm: Bajo estufa 600 · Cajonera de cocina 675 · Bajo 3 675; altos: /);
  assert.match(said, /Bajo esquinero: llega hasta la esquina y queda ciego del lado del muro este\. Su puerta abre hacia el cuarto\./);
  // Muebles en los dos muros; el esquinero, en la esquina del norte con el este, y el primer mueble del este a 650 de ella, sobre el gas.
  const items = await mine();
  assert.deepEqual([...new Set(items.map((i) => i.wall))].sort(), ["east", "north"]);
  const esq = items.find((i) => i.name === "Bajo esquinero");
  assert.deepEqual([esq.wall, esq.offset, esq.params.width, esq.params.blind], ["north", 2000, 1000, { side: "right", width: 650 }]);
  assert.ok(items.some((i) => i.name === "Alto esquinero" && i.wall === "north" && i.offset === 2300));
  const east = items.filter((i) => i.wall === "east" && i.elevation === 0);
  assert.equal(Math.min(...east.map((i) => i.offset)), 650);
  const stove = items.find((i) => i.name === "Bajo estufa");
  assert.deepEqual([stove.wall, stove.offset], ["east", 650]);
  // Cada mueble está en el árbol, y el precio sube.
  assert.equal(await h.page.locator(".node", { hasText: "Bajo esquinero" }).count(), 1);
  const after = await priced();
  assert.ok(after > before, `el precio no subió: ${before} → ${after}`);
  // Ningún aviso de muebles montados ni de puertas que chocan en la esquina.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForTimeout(300);
  assert.doesNotMatch(await h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent), /se solapan|esquinero: Puerta choca|choca con Bajo esquinero/);

  // Deshacer se lleva los dos brazos de un golpe y deja el muro seleccionado.
  await sel({ kind: "item", itemId: esq.id });
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  await h.page.waitForFunction(() => /Deshecho/.test(document.getElementById("toast").textContent));
  assert.equal(app.readWorld().items.filter((i) => i.roomId === room.id).length, 0);
  assert.deepEqual(await h.selection(), north);
  assert.equal(await priced(), before);
});

test("cocina con isla: con un muro seleccionado deja la fila y la isla suelta frente a ella, mirándola, con su pasillo; sube el precio y Deshacer se lleva todo", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 4 m al oeste del dormitorio"), /Cocineta: 4000 x 4000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  /** Espera a que el precio sea el del mundo de ahora, y lo devuelve. */
  const priced = async () => {
    const n = (await h.world()).items.length;
    await h.page.waitForFunction((items) => new RegExp(`(^|\\D)${items} mueble\\(s\\)`).test(document.getElementById("price-sub").textContent), n);
    return h.page.evaluate(() => window.__handy.getQuote().subtotal);
  };
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await h.say("punto de gas a 2,9 m de la izquierda");
  const before = await priced();

  // La orden está entre los ejemplos del muro.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: /^cocina con isla$/ }).count(), 1);
  const said = await h.say("cocina con isla");
  assert.match(said, /^Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo\(s\) con mesón corrido y 5 alto\(s\)\./);
  assert.match(said, /Isla de 2190 mm frente al muro norte, de 905 a 3095 mm, mirando a la cocina: Isla 1 730 · Isla 2 730 · Isla · cajonera 730\. Pasillo de 1000 mm entre los mesones y paso de 1724 mm detrás\./);
  // La fila en el norte y la isla suelta, de espaldas al muro sur: mira hacia la fila, con su frente a 1658 del muro norte (638 de la fila, 1000 de pasillo y 20 de vuelo).
  const items = await mine();
  const isle = items.filter((i) => i.name.startsWith("Isla"));
  assert.deepEqual(isle.map((i) => [i.name, i.wall, i.offset, i.params.width, i.gap]), [["Isla 1", "south", 2365, 730, 1724], ["Isla 2", "south", 1635, 730, 1724], ["Isla · cajonera", "south", 905, 730, 1724]]);
  assert.ok(items.filter((i) => !isle.includes(i)).every((i) => i.wall === "north"));
  assert.deepEqual(isle.find((i) => i.name === "Isla · cajonera").params.countertop, { span: 2190 });
  // Cada mueble de la isla está en el árbol, y el precio sube.
  assert.equal(await h.page.locator(".node", { hasText: "Isla · cajonera" }).count(), 1);
  const after = await priced();
  assert.ok(after > before, `el precio no subió: ${before} → ${after}`);
  // Ningún aviso de muebles montados, pasos angostos ni puertas de la isla que choquen.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForTimeout(300);
  // Cada aviso del cuarto por separado: los de la isla empiezan con su nombre ("Isla 1: Puerta (par) 2 choca con…", "Isla · cajonera: Un cajón choca con…").
  const warned = await h.page.locator("#props .issue").allTextContents();
  assert.ok(warned.length > 0);
  assert.deepEqual(warned.filter((m) => /se solapan|paso de \d+ mm|^Isla[^:]*: .*choca con|choca con Isla/.test(m)), []);

  // Deshacer se lleva la cocina y la isla de un golpe y deja el muro seleccionado. Con el primer mueble de la fila seleccionado, como lo deja la orden.
  await sel({ kind: "item", itemId: items.find((i) => i.name === "Bajo 1").id });
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  await h.page.waitForFunction(() => /Deshecho/.test(document.getElementById("toast").textContent));
  assert.equal(app.readWorld().items.filter((i) => i.roomId === room.id).length, 0);
  assert.deepEqual(await h.selection(), north);
  assert.equal(await priced(), before);
});

test("cocina con horno sin punto de gas: el horno va en su mueble con la estufa eléctrica encima, sin alto sobre él, y Deshacer se lleva todo", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const onFile = () => app.readWorld().items.filter((i) => i.roomId === room.id);
  const points = async () => (await h.world()).rooms.find((r) => r.id === room.id).points ?? [];
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  const emptied = () => h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  // Solo el punto de lavaplatos: en este cuarto no hay punto de gas.
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  assert.deepEqual((await points()).map((p) => p.kind), ["water", "drain"]);

  // La orden está entre los ejemplos del muro.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: /^\s*cocina con nevera y horno\s*$/ }).count(), 1);
  const said = await h.say("cocina con nevera y horno");
  // El horno ya no queda sin colocar: sale en su mueble, con un mueble de 600 entre el lavaplatos y él.
  assert.match(said, /^Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo\(s\) con mesón corrido, 2 electrodoméstico\(s\) y 6 alto\(s\)\. De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Cajonera de cocina 600 · Bajo horno 600 \(con Horno\) · Bajo 1 562 · Bajo 2 563\. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 462 · Alto 3 463 · Alto 4 562 · Alto 5 563\./);
  assert.match(said, /Sobre la estufa dejé libre para la campana\./);
  assert.match(said, /Bajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito\. Si tu estufa es de gas, deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez\./);
  assert.doesNotMatch(said, /Horno: sin colocar|Bajo estufa/);
  await hush();
  const items = await mine();
  assert.equal(items.length, 13);
  const housing = items.find((i) => i.name === "Bajo horno"), oven = items.find((i) => i.name === "Horno"), fridge = items.find((i) => i.name === "Nevera"), sink = items.find((i) => i.name === "Bajo lavaplatos");
  assert.deepEqual([housing.kind, housing.wall, housing.offset, housing.elevation, housing.params.width, housing.params.doors, housing.params.shelves], ["cabinet", "north", 2275, 0, 600, 0, 0]);
  assert.deepEqual([oven.kind, oven.appliance.type, oven.wall, oven.offset, oven.elevation, oven.params.width, oven.params.height, oven.params.depth], ["appliance", "oven", "north", 2293, 118, 564, 600, 550]);
  // Lejos del agua y de la nevera: 600 mm hasta el módulo del lavaplatos y más de 300 hasta la nevera.
  assert.equal(housing.offset - (sink.offset + sink.params.width), 600);
  assert.ok(housing.offset - (fridge.offset + fridge.params.width) >= 300);
  // Sin alto encima: ningún mueble colgado cruza el tramo del mueble del horno, y a sus dos lados sí hay.
  const hung = items.filter((i) => i.kind === "cabinet" && i.elevation > 0);
  assert.deepEqual(hung.filter((i) => i.offset < housing.offset + housing.params.width && i.offset + i.params.width > housing.offset).map((i) => i.name), []);
  assert.deepEqual(hung.filter((i) => i.elevation === 1500).map((i) => [i.offset, i.params.width]).sort((a, b) => a[0] - b[0]), [[750, 600], [1350, 462], [1812, 463], [2875, 562], [3437, 563]]);
  // Quedan guardados en el archivo y a la vista en la lista, cada uno en su renglón.
  assert.deepEqual(onFile().filter((i) => i.name === "Bajo horno" || i.name === "Horno").map((i) => [i.name, i.offset]).sort(), [["Bajo horno", 2275], ["Horno", 2293]]);
  assert.equal(await h.page.locator(".node", { hasText: "Bajo horno" }).count(), 1);
  assert.equal(await h.page.locator(".node", { hasText: /Horno/ }).count(), 1);
  // En la vista 3D el horno se selecciona con un clic, dentro de su mueble.
  await h.page.click("#frame");
  await h.page.waitForTimeout(400);
  const target = { kind: "item", itemId: oven.id };
  await sel(target);
  const at = await h.page.evaluate(() => window.__handy.selectionScreen());
  await sel({ kind: "world" });
  await h.page.mouse.click(at.x, at.y);
  assert.deepEqual(await h.selection(), target, "un clic sobre el horno en la vista debía seleccionarlo");
  // Avisos: al horno le falta la toma, y nada se solapa ni queda con el gas encerrado.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForFunction(() => /Horno no tiene una toma eléctrica/.test(document.getElementById("props").textContent));
  assert.doesNotMatch(await h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent), /se solapan|queda dentro de|Bajo horno tapa/);

  // Deshacer se lleva todo: muebles, nevera y horno. Los puntos del lavaplatos siguen ahí.
  await sel(target);
  await h.page.click("#undo");
  await emptied();
  assert.equal(onFile().length, 0);
  assert.equal(await h.page.locator(".node", { hasText: "Bajo horno" }).count(), 0);
  assert.equal(await h.page.locator(".node", { hasText: /Horno/ }).count(), 0);
  assert.deepEqual(await h.selection(), north);
  assert.deepEqual((await points()).map((p) => p.kind), ["water", "drain"]);

  // Con sus tomas, la del horno va detrás de él y sobre su mueble no hay toma de mesón.
  await hush();
  assert.match(await h.say("cocina con nevera, horno y tomas"), /Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; horno a 2575 y 300; /);
  const outlets = (await points()).filter((p) => p.kind === "outlet").map((p) => [p.name, p.offset, p.height]);
  assert.deepEqual(outlets.filter(([name]) => name === "Toma · horno"), [["Toma · horno", 2575, 300]]);
  assert.deepEqual(outlets.filter(([name, offset]) => name === "Toma · mesón" && offset >= 2275 && offset <= 2875), []);
  await h.page.click("#undo");
  await emptied();
  await h.page.waitForFunction((id) => !(window.__handy.getWorld().rooms.find((r) => r.id === id).points ?? []).some((p) => p.kind === "outlet"), room.id);
});

test("horno de torre: tres cajas junto a la nevera con el horno en la del medio, sin alto encima, entra al precio y Deshacer se lleva todo", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const onFile = () => app.readWorld().items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  const emptied = () => h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  /** Espera a que el precio de la esquina sea el del mundo de ahora, y devuelve lo de los muebles. */
  const furniture = async () => {
    const n = (await h.world()).items.length;
    await h.page.waitForFunction((items) => new RegExp(`(^|\\D)${items} mueble\\(s\\)`).test(document.getElementById("price-sub").textContent), n);
    return h.page.evaluate(() => window.__handy.getQuote().groups.furniture);
  };
  await sel(north); await h.say("punto de lavaplatos a 1,6 m de la izquierda");
  await sel(north); await h.say("punto de gas a 3,2 m de la izquierda");

  // La orden está entre los ejemplos del muro, y la cocina sale con la torre junto a la nevera.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: "cocina con nevera y horno de torre" }).count(), 1);
  const said = await h.say("cocina con nevera y horno de torre");
  assert.match(said, /^Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo\(s\) con mesón corrido, 2 electrodoméstico\(s\), 1 torre y 5 alto\(s\)\. De izquierda a derecha: Nevera 700 · Torre de horno 600 \(con Horno\) · Bajo lavaplatos 800 · Cajonera de cocina 750 · Bajo estufa 600 · Bajo 1 500\. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 475 · Alto 3 475 · Alto 4 500\./);
  assert.match(said, /Torre de horno: al fondo de la caja del horno se le hace un recorte para el enchufe y la ventilación\. La torre se fija al muro para que no se vuelque\./);
  assert.doesNotMatch(said, /Horno de torre: sin colocar|se pone aparte|Bajo horno/);
  await hush();
  const items = await mine();
  // Las tres cajas, una sobre otra, y el horno dentro de la del medio, entre sus costados, su piso y su techo.
  const box = (name) => items.find((i) => i.name === name);
  const low = box("Torre · bajo"), mid = box("Torre · horno"), high = box("Torre · alto"), oven = box("Horno");
  assert.deepEqual([low, mid, high].map((i) => [i.kind, i.wall, i.offset, i.elevation, i.params.width, i.params.height, i.params.depth]), [["cabinet", "north", 750, 0, 600, 720, 600], ["cabinet", "north", 750, 720, 600, 660, 600], ["cabinet", "north", 750, 1380, 600, 820, 600]]);
  assert.deepEqual([oven.kind, oven.appliance.type, oven.offset, oven.elevation, oven.params.width, oven.params.height], ["appliance", "oven", 768, 738, 564, 600]);
  assert.ok(oven.offset >= mid.offset + 18 && oven.offset + oven.params.width <= mid.offset + mid.params.width - 18);
  assert.ok(oven.elevation >= mid.elevation + 18 && oven.elevation + oven.params.height <= mid.elevation + mid.params.height - 18);
  // Sin alto encima: lo único colgado sobre su tramo es su propia caja de arriba. Al lado, la nevera con su puente.
  const hung = items.filter((i) => i.kind === "cabinet" && i.elevation > 0 && !i.name.startsWith("Torre · "));
  assert.deepEqual(hung.filter((i) => i.offset < 1350 && i.offset + i.params.width > 750).map((i) => i.name), []);
  assert.deepEqual([box("Nevera").offset, box("Puente nevera").offset, box("Alto 1").offset], [25, 0, 1350]);
  // Guardadas en el archivo y en la lista, cada caja en su renglón.
  assert.deepEqual(onFile().filter((i) => i.name.startsWith("Torre · ")).map((i) => i.name).sort(), ["Torre · alto", "Torre · bajo", "Torre · horno"]);
  assert.equal(await h.page.locator(".node", { hasText: "Torre · " }).count(), 3);
  // Nada se solapa, nada tapa un punto ni encierra el gas.
  await sel({ kind: "room", roomId: room.id });
  await h.page.waitForFunction(() => /Horno no tiene una toma eléctrica/.test(document.getElementById("props").textContent));
  assert.doesNotMatch(await h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent), /se solapan|queda dentro de|Torre · \w+ tapa/);
  // Entra al precio: sin su caja de arriba, los muebles cuestan menos.
  const whole = await furniture();
  assert.ok(whole > 0);
  await sel({ kind: "item", itemId: high.id });
  await h.say("quítalo");
  await h.page.waitForFunction((id) => !window.__handy.getWorld().items.some((i) => i.id === id), high.id);
  assert.ok(await furniture() < whole, "la caja de arriba de la torre debía entrar al precio");
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.some((i) => i.id === id), high.id);
  assert.equal(await furniture(), whole);

  // Deshacer se lleva todo: cajas, horno, nevera, muebles y puente. Los puntos siguen ahí.
  await sel({ kind: "item", itemId: low.id });
  await h.page.click("#undo");
  await emptied();
  assert.equal(onFile().length, 0);
  assert.equal(await h.page.locator(".node", { hasText: /Torre|Horno/ }).count(), 0);
  assert.deepEqual(((await h.world()).rooms.find((r) => r.id === room.id).points ?? []).map((p) => p.kind), ["water", "drain", "gas"]);
});

test("costado de remate: el lavavajillas en la punta lleva un tablero que cierra y sostiene el mesón; se ve, se selecciona, entra al precio y Deshacer se lo lleva", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 1,6 x 3 m al oeste del dormitorio"), /Cocineta: 1600 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  /** Espera a que el precio de la esquina sea el del mundo de ahora, y devuelve lo de los muebles. */
  const furniture = async () => {
    const n = (await h.world()).items.length;
    await h.page.waitForFunction((items) => new RegExp(`(^|\\D)${items} mueble\\(s\\)`).test(document.getElementById("price-sub").textContent), n);
    return h.page.evaluate(() => window.__handy.getQuote().groups.furniture);
  };
  await sel(north); await h.say("punto de lavaplatos a 1,1 m de la izquierda");

  // La orden de siempre, que está entre los ejemplos del muro. El lavaplatos queda cerca de la punta: el lavavajillas va a su izquierda, con el costado.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: /^cocina con lavavajillas$/ }).count(), 1);
  const said = await h.say("cocina con lavavajillas");
  assert.match(said, /^Cocina de 1600 mm en el muro norte, desde 0 mm de la izquierda: 1 bajo\(s\) con mesón corrido, 1 costado, 1 electrodoméstico\(s\) y 2 alto\(s\)\. De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800\./);
  assert.match(said, /Costado de remate: cierra la punta junto al lavavajillas y sostiene el mesón\. Va del mismo tablero, fijado al piso con dos escuadras\. Queda un remate de 82 mm a 0 mm de la izquierda/);
  assert.doesNotMatch(said, /Lavavajillas: sin colocar/);
  await hush();
  const items = await mine();
  const panel = items.find((i) => i.name === "Costado de remate");
  assert.deepEqual([panel.kind, panel.wall, panel.offset, panel.elevation, panel.params], ["cabinet", "north", 82, 0, { width: 18, height: 900, depth: 618, panelOnly: true, countertop: { span: 1418, cutouts: [{ kind: "sink", x: 638, y: 50, width: 730, depth: 440 }] } }]);
  assert.deepEqual(items.filter((i) => i.elevation === 0).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]), [["Costado de remate", 82, 18], ["Lavavajillas", 100, 600], ["Bajo lavaplatos", 700, 800]]);
  assert.ok(app.readWorld().items.some((i) => i.id === panel.id), "el costado debía guardarse en el archivo");
  // Nada se solapa ni tapa un punto.
  await sel({ kind: "room", roomId: room.id });
  assert.doesNotMatch(await h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent), /Costado de remate (y .* se solapan|tapa|se mete)/);

  // Se selecciona en la lista y en la vista 3D, y el panel lo muestra como un solo tablero, con lo que tiene sentido pedirle.
  await h.pick("Costado de remate");
  assert.deepEqual(await h.selection(), { kind: "item", itemId: panel.id });
  const props = await h.page.textContent("#props");
  assert.match(props, /costado de remate · un solo tablero/);
  assert.match(props, /18 × 900 × 618/);
  assert.doesNotMatch(props, /Puertas|Repisas|Zócalo/);
  assert.deepEqual(await h.page.locator("#props .ex").allTextContents(), ["¿cómo se arma?", "quítalo"]);
  const front = await h.page.evaluate(() => window.__handy.selectionScreen());
  await sel({ kind: "world" });
  let hit = false;
  for (let dx = 0; dx <= 8 && !hit; dx++) for (const sx of dx ? [-1, 1] : [1]) {
    await h.page.mouse.click(front.x + sx * dx, front.y);
    const s = await h.selection();
    if (s.kind === "item" && s.itemId === panel.id) { hit = true; break; }
  }
  assert.ok(hit, "un clic en el frente del costado debía seleccionarlo");
  // Pedirle puertas no cambia nada y dice por qué.
  assert.match(await h.say("2 puertas"), /es un solo tablero: no lleva puertas/);
  assert.deepEqual((await mine()).find((i) => i.id === panel.id).params, panel.params);
  // Su manual dice cómo se fija.
  await h.say("¿cómo se arma?");
  await h.page.waitForFunction(() => /Fija el costado de remate/.test(document.body.textContent));
  await h.page.keyboard.press("Escape");

  // Entra al precio: sin él, los muebles cuestan menos.
  const whole = await furniture();
  assert.ok(whole > 0);
  await sel({ kind: "item", itemId: panel.id });
  await h.say("quítalo");
  await h.page.waitForFunction((id) => !window.__handy.getWorld().items.some((i) => i.id === id), panel.id);
  assert.ok(await furniture() < whole, "el costado debía entrar al precio");
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.some((i) => i.id === id), panel.id);
  assert.equal(await furniture(), whole);

  // Deshacer la cocina se lleva el costado con todo lo demás. Los puntos siguen ahí.
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  assert.equal(app.readWorld().items.filter((i) => i.roomId === room.id).length, 0);
  assert.equal(await h.page.locator(".node", { hasText: "Costado de remate" }).count(), 0);
  assert.deepEqual(((await h.world()).rooms.find((r) => r.id === room.id).points ?? []).map((p) => p.kind), ["water", "drain"]);
});

test("calados: la cocina con lavaplatos y gas deja el mesón con sus calados en el modelo y la escena dibuja los huecos", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await h.say("punto de gas a 2,9 m de la izquierda");
  await sel(north);
  const said = await h.say("cocina");
  assert.match(said, /Calado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda del mesón\. Antes de cortar, confírmalo con la plantilla del lavaplatos\./);
  assert.match(said, /Calado de la estufa: 560 x 490 mm, a 50 del frente y a 2620 de la punta izquierda del mesón\./);
  // En el modelo de la pieza: el mesón de "Bajo 1" lleva los dos huecos, medidos en ella.
  const carrier = (await h.world()).items.find((i) => i.roomId === room.id && i.name === "Bajo 1");
  assert.deepEqual(carrier.params.countertop, { span: 4000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }] });
  assert.ok(app.readWorld().items.some((i) => i.id === carrier.id && i.params.countertop.cutouts.length === 2), "los calados debían guardarse en el archivo");
  // En la escena: el mesón es una forma con dos agujeros, con muchos más vértices que una caja (24), del largo y el fondo del mesón.
  const tops = (await h.page.evaluate(() => window.__handy.counters())).filter((c) => c.itemId === carrier.id);
  assert.equal(tops.length, 1);
  assert.equal(tops[0].holes, 2);
  assert.ok(tops[0].vertices > 100, `el mesón debía llevar los huecos y tiene ${tops[0].vertices} vértices`);
  const holes = (await h.page.evaluate(() => window.__handy.holes())).find((x) => x.itemId === carrier.id);
  assert.deepEqual(holes.size, [4000, 18, 638]);
  // Visto desde arriba, el hueco deja ver lo que hay debajo: un rayo vertical por el calado no choca con el mesón.
  // El hueco va de 148 a 588 desde el muro (a 50 del frente, que está a 638): a 560 cae dentro; a 100, junto al muro, el mesón está entero.
  const ray = (x, z) => h.page.evaluate(([id, x, z]) => window.__handy.rayDown(id, x, z), [carrier.id, x, z]);
  assert.deepEqual([await ray(1200, 368), await ray(1200, 560), await ray(1200, 100), await ray(400, 368)], [false, false, true, true]);
  // El despiece dice el calado en la pieza y el plano de corte no se rompe.
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#export-cut")]);
  const html = readFileSync(await download.path(), "utf8");
  assert.match(html, /Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda\. Calado de la estufa 560 x 490, a 50 del frente y a 2620 de la izquierda\./);
  // Deshacer se lleva la cocina y sus mesones.
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  assert.equal((await h.page.evaluate(() => window.__handy.counters())).filter((c) => c.itemId === carrier.id).length, 0);
});

test("mesón de granito: cambia el precio, sale del despiece de melamina con su línea por metro, se pinta de piedra y Deshacer lo deja todo como estaba", async ({ h, app }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("cocineta de 4 x 3 m al oeste del dormitorio"), /Cocineta: 4000 x 3000 x 2400 mm, al oeste de Dormitorio/);
  const room = (await h.world()).rooms.find((r) => r.name === "Cocineta");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const hush = () => h.page.evaluate(() => document.getElementById("toast").click());
  const priced = async () => {
    const n = (await h.world()).items.length;
    await h.page.waitForFunction((items) => new RegExp(`(^|\\D)${items} mueble\\(s\\)`).test(document.getElementById("price-sub").textContent), n);
    return h.page.evaluate(() => window.__handy.getQuote());
  };
  await sel(north); await h.say("punto de lavaplatos a 1,2 m de la izquierda");
  await h.say("punto de gas a 2,9 m de la izquierda");
  // La cocina de melamina, para comparar, y deshecha.
  await sel(north);
  await h.say("cocina");
  const melamine = await priced();
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  const before = await priced(), snapshot = JSON.stringify(app.readWorld().rooms);

  // La orden está entre los ejemplos del muro.
  await sel(north); await hush();
  assert.equal(await h.page.locator(".ex", { hasText: /^cocina con mesón de granito$/ }).count(), 1);
  const said = await h.say("cocina con mesón de granito");
  assert.match(said, /Mesón de granito 20 mm: 4000 mm en total, en 2 piezas\. Se compra por metro y lo corta la tienda\./);
  assert.match(said, /En granito, los calados los corta la tienda: lleva la plantilla del lavaplatos y la de la estufa\./);
  await hush();
  const items = await mine();
  const carrier = items.find((i) => i.name === "Bajo 1");
  assert.deepEqual(carrier.params.countertop, { span: 4000, material: "granito", cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }], joints: [2100] });
  // Los bajos quedan de 880 de cuerpo; con el mesón, 900.
  assert.ok(items.filter((i) => i.elevation === 0 && i !== carrier).every((i) => i.params.underCountertop?.material === "granito"));
  // Se pinta de piedra: dos piezas grises, cada una con su hueco.
  const tops = (await h.page.evaluate(() => window.__handy.counters())).filter((c) => c.itemId === carrier.id);
  assert.deepEqual(tops.map((c) => [c.material, c.color, c.holes]), [["countertop-granito", 0x55575c, 1], ["countertop-granito", 0x55575c, 1]]);

  // El precio cambia (con los precios de ejemplo, sube): la línea por metro entra, y el mesón sale de la melamina y del tapacanto.
  const granite = await priced();
  assert.notEqual(granite.subtotal, melamine.subtotal);
  assert.ok(granite.subtotal > melamine.subtotal, `${melamine.subtotal} → ${granite.subtotal}`);
  assert.deepEqual(granite.lines.filter((l) => l.category === "countertop").map((l) => [l.description, l.qty, l.unit, l.total]), [["Mesón de granito 20 mm", 4, "meter", 480]]);
  const edge = (q) => q.lines.filter((l) => l.category === "edgeband").reduce((a, l) => a + l.total, 0);
  assert.ok(edge(granite) < edge(melamine));
  await h.page.hover("#price-total");
  assert.match(await h.page.textContent("#price-pop"), /Mesón de granito 20 mm × 4 m/);
  // El despiece: el mesón no está en la lista de tableros, sí en su sección por metro.
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#export-cut")]);
  const html = readFileSync(await download.path(), "utf8");
  const boards = html.slice(html.indexOf("<h2>Lista de piezas de tablero</h2>"), html.indexOf("<h2>Plano de corte</h2>"));
  assert.doesNotMatch(boards, /Mesón/);
  assert.match(html, /<li><strong>4 m<\/strong> de Mesón de granito 20 mm, en 2 pieza\(s\)<\/li>/);
  assert.match(html, /<h2>Mesón por metro<\/h2>/);
  assert.match(html, /Bajo 1 · Mesón corrido · pieza 1 de 2: 2100 x 638 mm\. Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda\./);

  // Deshacer lo deja todo como estaba: sin muebles, el mismo precio, los mismos puntos.
  await sel({ kind: "item", itemId: carrier.id });
  await h.page.click("#undo");
  await h.page.waitForFunction((id) => window.__handy.getWorld().items.filter((i) => i.roomId === id).length === 0, room.id);
  assert.equal(app.readWorld().items.filter((i) => i.roomId === room.id).length, 0);
  assert.equal(JSON.stringify(app.readWorld().rooms), snapshot);
  assert.deepEqual(await h.selection(), north);
  assert.equal((await priced()).subtotal, before.subtotal);
});

test("electrodomésticos: se colocan por nombre, avisan de conexiones y espacio, y reemplazan un mueble", async ({ h }) => {
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  assert.match(await h.say("lavandería de 3 x 2 m"), /Lavandería/);
  const room = (await h.world()).rooms.find((r) => r.name === "Lavandería");
  const sel = (s) => h.page.evaluate((x) => window.__handy.select(x), s);
  const north = { kind: "wall", roomId: room.id, wall: "north" };
  const mine = async () => (await h.world()).items.filter((i) => i.roomId === room.id);
  const warnings = () => h.page.evaluate(() => document.getElementById("props").textContent + document.getElementById("issues").textContent);

  // La lavadora sale con sus medidas de costumbre y dice qué le falta.
  await sel(north);
  assert.match(await h.say("lavadora a 50 cm de la izquierda"), /^Lavadora de 600 x 850 x 600 mm en el muro norte, de 500 a 1100 mm\. Necesita al frente 700 mm libres y cerca: agua, desagüe, toma/);
  const washer = await h.selection();
  assert.equal((await mine())[0].kind, "appliance");
  assert.match(await h.page.textContent("#props"), /Electrodoméstico\s*Lavadora/);
  await h.page.waitForFunction(() => /no tiene un punto de agua ni un desagüe ni una toma eléctrica/.test(document.getElementById("props").textContent + document.getElementById("issues").textContent));

  // Con sus puntos y una toma cerca, el aviso desaparece; que queden detrás del aparato no es problema.
  await sel(north); await h.say("punto de lavadora a 80 cm de la izquierda");
  await sel(north); await h.say("toma a 1 m de la izquierda a 1,2 m del piso");
  await sel(washer);
  await h.page.waitForFunction(() => !/a menos de un metro|tapa /.test(document.getElementById("props").textContent));
  assert.doesNotMatch(await warnings(), /Lavadora no tiene|Lavadora tapa/);

  // No se arma ni se le agregan partes; sí se le cambian las medidas.
  await h.page.click("#export-assembly");
  await h.page.waitForFunction(() => /es un electrodoméstico: viene armado/.test(document.getElementById("toast").textContent));
  assert.equal(await h.page.locator("#asm").count(), 0);
  assert.match(await h.say("agrega una repisa"), /es un electrodoméstico/);
  assert.match(await h.say("ancho 68 cm"), /680/);

  // Cambiar un mueble por un electrodoméstico conserva el sitio.
  await sel(north);
  assert.match(await h.say("gabinete de 80 x 90 x 60 con 2 puertas a 20 cm de la derecha"), /Gabinete de 800/);
  assert.match(await h.say("cámbialo por una secadora"), /^Secadora de 600 x 850 x 600 mm donde estaba Gabinete\. Sobra un hueco de 200 mm/);
  const items = await mine();
  assert.deepEqual(items.map((i) => i.kind), ["appliance", "appliance"]);
  // El precio no cuenta electrodomésticos: solo quedan los puntos de instalación de este cuarto.
  assert.equal((await h.page.evaluate(() => window.__handy.getQuote().lines.filter((l) => /Lavandería/.test(l.description)).every((l) => /Llave|Sifón|Toma|Caja|Tubería|Cable/.test(l.description)))), true);

  for (const i of items) { await sel({ kind: "item", itemId: i.id }); await h.say("quítalo"); }
  for (const p of (await h.world()).rooms.find((r) => r.id === room.id).points ?? []) { await sel({ kind: "point", roomId: room.id, pointId: p.id }); await h.say("quítala"); }
  assert.equal((await mine()).length, 0);
});

test("armado paso a paso en 3D: niveles de detalle, piezas que entran, puntos de herraje y manual imprimible", async ({ h }) => {
  // Con varios muebles y nada seleccionado, pide escoger uno.
  await h.page.keyboard.press("Escape");
  await h.page.evaluate(() => window.__handy.select({ kind: "world" }));
  if ((await h.world()).items.length > 1) {
    await h.page.click("#export-assembly");
    await h.page.waitForFunction(() => /Haz clic en un mueble/.test(document.getElementById("toast").textContent));
  }
  const item = (await h.world()).items.find((i) => i.kind !== "frame");
  await h.page.evaluate((id) => window.__handy.select({ kind: "item", itemId: id }), item.id);
  await h.page.click("#export-assembly");
  await h.page.waitForSelector("#asm canvas");
  const st = () => h.page.evaluate(() => window.__handy.assembly().state());
  const level = (id) => h.page.click(`.seg button[data-level="${id}"]`);

  // Guiado: empieza reconociendo piezas, con el mueble entero a la vista.
  await level("guided");
  let s = await st();
  assert.equal(s.level, "guided");
  assert.equal(s.title, "Reconoce las piezas y los herrajes");
  assert.ok(s.visible >= 6 && s.fresh.length === 0);
  const guidedSteps = s.steps;
  assert.equal(await h.page.locator("#asm-steps button").count(), guidedSteps);

  // Siguiente: el piso llega al costado acostado, con sus tres herrajes señalados y las acciones con medidas.
  await h.page.click("#asm-next");
  s = await st();
  assert.deepEqual([s.step, s.fresh, s.lying, s.points], [1, ["side-left", "bottom"], true, 3]);
  assert.ok(s.actions >= 4);
  const info = await h.page.textContent("#asm-info");
  assert.match(info, /Paso 2 de \d+/);
  assert.match(info, /en el costado izquierdo \(A\), en la cara derecha, sobre la línea a \d+ mm desde abajo/);
  assert.match(info, /Antes de seguir/);
  assert.equal(await h.page.locator(".asm-tag").count(), 2);
  // La pieza llega animada y termina en su sitio.
  await h.page.waitForFunction(() => window.__handy.assembly().state().progress === 1, null, { timeout: 6000 });
  // El dibujo no está vacío: hay píxeles distintos al fondo.
  const painted = await h.page.evaluate(() => {
    const c = document.querySelector("#asm canvas"), probe = document.createElement("canvas");
    probe.width = 160; probe.height = 100;
    const g = probe.getContext("2d"); g.drawImage(c, 0, 0, 160, 100);
    const d = g.getImageData(0, 0, 160, 100).data; const seen = new Set();
    for (let i = 0; i < d.length; i += 4) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
    return seen.size;
  });
  assert.ok(painted > 3, `el lienzo del armado parece vacío (${painted} colores)`);

  // Teclado: flechas para avanzar y volver; las teclas no llegan al visor de atrás.
  const before = JSON.stringify(await h.world());
  await h.page.keyboard.press("ArrowRight");
  assert.equal((await st()).step, 2);
  await h.page.keyboard.press("ArrowLeft");
  assert.equal((await st()).step, 1);
  await h.page.keyboard.press("Delete");
  assert.equal(JSON.stringify(await h.world()), before);

  // Cambiar de nivel conserva el punto del armado; el experto resume en pocas fases sin acciones.
  await level("normal");
  s = await st();
  assert.ok(s.steps < guidedSteps);
  assert.ok(s.fresh.includes("bottom"));
  assert.equal(s.actions, 0);
  await level("expert");
  s = await st();
  assert.equal(s.title, "Arma la caja");
  assert.ok(s.steps <= 4);

  // El manual imprimible sale al nivel elegido y trae el plano de perforación.
  await level("guided");
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#asm-print")]);
  assert.match(download.suggestedFilename(), new RegExp(`-armado-${item.id}-guided\\.html$`));
  const html = readFileSync(await download.path(), "utf8");
  const doc = await h.page.context().newPage();
  await doc.setContent(html);
  assert.equal(await doc.locator("section.step").count(), guidedSteps);
  assert.ok((await doc.locator("ol.acts li").count()) > 20);
  assert.ok((await doc.locator("section.drill svg").count()) >= 4);
  assert.match(await doc.textContent("body"), /Plano de perforación/);
  assert.equal(await doc.locator("text=NaN").count(), 0);
  await doc.close();

  // Llegar al final cierra; Esc también. Y se abre pidiéndolo con palabras.
  await h.page.keyboard.press("Escape");
  await h.page.waitForSelector("#asm", { state: "detached" });
  assert.equal(await h.page.evaluate(() => window.__handy.assembly()), undefined);
  await h.page.fill("#cmd-input", "¿cómo se arma?");
  await h.page.keyboard.press("Enter");
  await h.page.waitForSelector("#asm canvas");
  await h.page.click("#asm-close");
  await h.page.waitForSelector("#asm", { state: "detached" });
});

test("el despiece descarga un documento con lista de piezas y plano de corte", async ({ h }) => {
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#export-cut")]);
  assert.match(download.suggestedFilename(), /-despiece\.html$/);
  const html = readFileSync(await download.path(), "utf8");
  assert.match(html, /tablero\(s\) de Melamina 18 mm Blanco/);
  assert.match(html, /Tablero 1 de \d+/);
  assert.match(html, /Armario · Costado izquierdo/);
  // El documento debe abrir y dibujar el plano sin errores.
  const doc = await h.page.context().newPage();
  await doc.setContent(html);
  assert.ok((await doc.locator("svg rect").count()) > 20);
  assert.ok((await doc.locator("tbody tr").count()) > 10);
  await doc.close();
});

test("precios propios: se anotan escribiendo, la IA los actualiza por archivo y el total deja el catálogo de ejemplo", async ({ h, app }) => {
  const sub = () => h.page.textContent("#price-sub");
  const total = () => h.page.textContent("#price-total");
  assert.match(await sub(), /precios de ejemplo/);
  assert.match(await total(), /^US\$ /);

  const said = await h.say("precio melamina 18 blanco 185.000 en Madecentro");
  assert.match(said, /Anotado: Melamina 18 mm Blanco a \$ 185\.000 por tablero en Madecentro\. Desde ahora/);
  await h.page.waitForFunction(() => /tus precios/.test(document.getElementById("price-sub").textContent));
  assert.match(await sub(), /COP · .*faltan \d+ precios · tus precios/);
  assert.match(await total(), /^\$ \d/);
  const sheets = (await h.page.evaluate(() => window.__handy.getQuote().lines.find((l) => l.category === "board" && !l.missing).qty));
  assert.equal(await total(), `$ ${(185000 * sheets).toLocaleString("es-CO")}`);
  const file = join(app.dir, "precios.json");
  const saved = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(saved.entries.length, 1);
  assert.deepEqual([saved.currency, saved.entries[0].store, saved.entries[0].price, saved.entries[0].attributes.thickness], ["COP", "Madecentro", 185000, 18]);

  // La IA anota otro precio por MCP: llega solo al visor.
  const hinge = await h.page.evaluate(() => window.__handy.getQuote().lines.find((l) => l.category === "hinge").need);
  saved.entries.push({ id: "hinge-35-homecenter", category: "hinge", name: "Bisagra cazoleta 35 mm", store: "Homecenter", price: 4500, unit: "unit", seenAt: "2026-09-01", itemId: hinge.itemId, url: "https://example.test/bisagra" });
  writeFileSync(file, JSON.stringify(saved, null, 2));
  await h.page.waitForFunction(() => window.__handy.getPrices().entries.length === 2, null, { timeout: 5000 });
  await h.page.waitForFunction(() => /Tu IA actualizó los precios/.test(document.getElementById("toast").textContent));

  // El resumen dice dónde se compra cada cosa y cuáles precios están viejos.
  await h.page.hover("#price");
  await h.page.waitForFunction(() => /Por tienda/.test(document.getElementById("price-pop").textContent));
  const pop = await h.page.textContent("#price-pop");
  assert.match(pop, /Madecentro/);
  assert.match(pop, /Homecenter · precio viejo/);
  assert.match(pop, /sin precio/);
  assert.match(pop, /1 con más de 30 días/);
  await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await h.page.click("#ask-prices");
  await h.page.waitForFunction(() => /Copiado/.test(document.getElementById("toast").textContent));
  const copied = await h.page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /prices_needed/);
  assert.match(copied, /- Tapacanto|- Bisagra|- Excéntrica|- Tornillo/);
  assert.doesNotMatch(copied, /- Melamina 18 mm Blanco/); // ya tiene precio al día
  await h.page.mouse.move(5, 300);

  assert.match(await h.say("¿cuánto cuesta?"), /Va en \$ [\d.]+, y faltan \d+ precios/);
  assert.match(await h.say("precio lavavajillas 2.000.000"), /No encuentro ese renglón/);
  assert.match(await h.say("quita el precio de la bisagra"), /Quité el precio/);
  assert.match(await h.say("quita el precio de la melamina 18 blanco"), /Quité el precio/);
  await h.page.waitForFunction(() => /precios de ejemplo/.test(document.getElementById("price-sub").textContent));
  assert.match(await total(), /^US\$ /);
});

test("tema claro y oscuro cambian los tokens", async ({ h }) => {
  const bg = () => h.page.evaluate("getComputedStyle(document.getElementById('app')).getPropertyValue('--bg').trim()");
  await h.page.evaluate("document.getElementById('app').dataset.theme = 'dark'");
  const dark = await bg();
  await h.page.evaluate("document.getElementById('app').dataset.theme = 'light'");
  assert.notEqual(await bg(), dark);
});

// ---------- Espacios: plano 2D y muros ----------

/** Clic en un punto del plano, en mm de la casa. */
async function clickPlan(h, x, z) {
  const p = await h.page.evaluate(([a, b]) => window.__handy.planPoint(a, b), [x, z]);
  await h.page.mouse.click(p.x, p.y);
  await h.page.waitForTimeout(120);
}

/** Arrastra en el plano de un punto a otro, en mm de la casa, en `steps` pasos. `before` corre antes de soltar. */
async function dragPlan(h, from, to, before, steps = 12) {
  const a = await h.page.evaluate(([x, z]) => window.__handy.planPoint(x, z), from);
  const b = await h.page.evaluate(([x, z]) => window.__handy.planPoint(x, z), to);
  await h.page.mouse.move(a.x, a.y);
  await h.page.mouse.down();
  for (let i = 1; i <= steps; i++) await h.page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
  await h.page.waitForTimeout(150);
  if (before) await before();
  await h.page.mouse.up();
  await h.page.waitForTimeout(400);
}

const planText = (h) => h.page.evaluate("window.__handy.planSvg()");

test("secciones: Muebles por defecto, Espacios abre el plano con sus recintos, Objetos dice qué será, y se recuerda al recargar", async ({ h }) => {
  assert.equal(await h.page.evaluate("window.__handy.section()"), "muebles");
  assert.equal(await h.page.getAttribute("#tab-muebles", "aria-selected"), "true");
  assert.equal(await h.page.isVisible("#plan"), false);
  assert.equal(await h.page.isVisible("#view canvas"), true);

  await h.page.click("#tab-espacios");
  assert.equal(await h.page.evaluate("window.__handy.section()"), "espacios");
  assert.equal(await h.page.evaluate("window.__handy.viewMode()"), "plan");
  assert.equal(await h.page.isVisible("#plan svg"), true);
  const svg = await planText(h);
  // Una por recinto, con su nombre y m²; ocho muros (dos habitaciones sueltas) y cuatro aberturas.
  assert.equal((svg.match(/class="plan-room[ "]/g) ?? []).length, 2);
  assert.match(svg, />Dormitorio · 11,52 m²</);
  assert.match(svg, />Cocina · 6,72 m²</);
  assert.equal((svg.match(/class="plan-wall[ "]/g) ?? []).length, 8);
  assert.equal((svg.match(/class="plan-opening /g) ?? []).length, 4);
  assert.equal((svg.match(/class="plan-swing"/g) ?? []).length, 1);
  // La lista muestra habitaciones, muros y aberturas, pero no muebles; el panel de la habitación suma área libre y perímetro.
  assert.equal(await h.page.locator(".node", { hasText: "Armario" }).count(), 0);
  assert.equal(await h.page.locator(".node", { hasText: "Ventana" }).count(), 2);
  await h.pick("Dormitorio");
  assert.match(await h.page.textContent("#props"), /Área libre11,52 m²/);
  assert.match(await h.page.textContent("#props"), /Perímetro13,60 m/);
  assert.match(await h.page.textContent("#props"), /llámala Estudio/);
  // El interruptor Plano / 3D y los atajos de la barra.
  await h.page.click("#mode-3d");
  assert.equal(await h.page.isVisible("#plan"), false);
  assert.equal(await h.page.isVisible("#view canvas"), true);
  assert.match(await h.say("plano"), /Plano de la casa/);
  assert.equal(await h.page.isVisible("#plan svg"), true);
  assert.match(await h.say("vista 3d"), /Vista 3D/);
  assert.equal(await h.page.evaluate("window.__handy.viewMode()"), "3d");
  await h.page.click("#mode-plan");

  await h.page.click("#tab-objetos");
  assert.equal(await h.page.isVisible("#objects"), true);
  assert.match(await h.page.textContent("#objects"), /soportes de repisa/);
  assert.match(await h.page.textContent("#objects"), /próxima versión/);
  assert.equal(await h.page.locator("#objects button").count(), 0);
  assert.equal(await h.page.isVisible("#view"), false);
  // Con el teclado: flecha a la izquierda vuelve a Muebles.
  await h.page.focus("#tab-objetos");
  await h.page.keyboard.press("ArrowLeft");
  assert.equal(await h.page.evaluate("window.__handy.section()"), "muebles");
  assert.equal(await h.page.evaluate("document.activeElement.id"), "tab-muebles");
  assert.equal(await h.page.isVisible("#view canvas"), true);
  assert.equal(await h.page.locator(".node", { hasText: "Armario" }).count(), 2);

  // Desde Muebles, "plano" lleva a Espacios; y la sección se recuerda al recargar.
  assert.match(await h.say("vista de planta"), /Plano de la casa/);
  assert.equal(await h.page.evaluate("window.__handy.section()"), "espacios");
  await h.page.reload();
  await h.page.waitForFunction("window.__handy && window.__handy.ready === true");
  assert.equal(await h.page.evaluate("window.__handy.section()"), "espacios");
  assert.equal(await h.page.isVisible("#plan svg"), true);
});

test("selección en el plano: clic en un muro, una puerta nueva aparece con su arco y se selecciona con clic", async ({ h, app }) => {
  await h.page.click("#tab-espacios");
  // Muro oeste de la Cocina: de x 3850 a 4000, a lo largo de z 0 a 2400.
  await clickPlan(h, 3925, 2000);
  assert.deepEqual(await h.selection(), { kind: "wall", roomId: "cocina", wall: "west" });
  assert.equal(await h.page.textContent("#sel-chip"), "Cocina · muro oeste");
  assert.equal(await h.page.textContent("#cmd-prefix"), "Cocina · muro oeste ›");
  assert.match(await planText(h), /class="plan-wall plan-selected[^"]*" data-sel="\{&quot;kind&quot;:&quot;wall&quot;,&quot;roomId&quot;:&quot;cocina&quot;,&quot;wall&quot;:&quot;west&quot;\}"/);
  assert.match(await h.say("pon una puerta de 80 x 205 a 1 m de la izquierda"), /Puerta de 800 x 2050 mm en el muro oeste, a 1000 mm de la izquierda/);
  assert.equal(app.readWorld().rooms[1].openings.filter((o) => o.type === "door").length, 1);
  const svg = await planText(h);
  assert.equal((svg.match(/class="plan-swing"/g) ?? []).length, 2);
  // Desde el sur: de 2400 - 1000 - 800 = 600 a 1400; bisagra a la izquierda (el sur) y la hoja hacia dentro (el este).
  assert.match(svg, /<line class="plan-leaf" x1="4000" y1="1400" x2="4800" y2="1400"/);
  // Clic en vacío, fuera de la casa: nada seleccionado. Luego clic en el hueco de la puerta.
  await clickPlan(h, 3700, -1500);
  assert.deepEqual(await h.selection(), { kind: "world" });
  await clickPlan(h, 3925, 1000);
  assert.deepEqual(await h.selection(), { kind: "opening", roomId: "cocina", openingId: "door-west" });
  assert.equal(await h.page.textContent("#sel-chip"), "Cocina · puerta del muro oeste");
  // Un mueble y una habitación también se seleccionan en el plano.
  await clickPlan(h, 4300, 300);
  assert.deepEqual(await h.selection(), { kind: "item", itemId: "bajo-1" });
  await clickPlan(h, 5800, 1600);
  assert.deepEqual(await h.selection(), { kind: "room", roomId: "cocina" });
  // Pasar el puntero resalta.
  const p = await h.page.evaluate(() => window.__handy.planPoint(1800, 3250));
  await h.page.mouse.move(p.x, p.y);
  await h.page.waitForTimeout(100);
  assert.equal(await h.page.locator("#plan .plan-hover").count(), 1);
});

test("mover un muro en el plano: la habitación crece, lo de dentro no se mueve, el piso cambia de precio, flechas y Esc, y Deshacer lo deja como estaba", async ({ h, app }) => {
  await h.page.click("#tab-espacios");
  await h.pick("Dormitorio");
  await h.say("piso de porcelanato 60 x 60");
  const start = app.readWorld();
  const price = await h.page.textContent("#price-total");
  // Caja en la casa de cada mueble que no va en el muro oeste (el que se corre).
  const westItems = start.items.filter((i) => i.wall === "west").map((i) => i.id);
  const boxes = async () => { const all = await h.page.evaluate("window.__handy.itemBoxes()"); return JSON.stringify(Object.entries(all).filter(([id]) => !westItems.includes(id))); };
  const startBoxes = await boxes();
  // Con la habitación seleccionada, se arrastra su muro oeste 30 cm hacia afuera (hacia la izquierda).
  await dragPlan(h, [-50, 1600], [-350, 1600]);
  let w = app.readWorld();
  const dorm = w.rooms[0];
  assert.ok(Math.abs(dorm.width - 3900) <= 20, `ancho ${dorm.width}`);
  const d = dorm.width - 3600;
  assert.deepEqual(dorm.origin, [-d, 0]);
  assert.match(await h.page.textContent("#toast"), new RegExp(`Muro oeste corrido ${d} mm hacia afuera: Dormitorio queda de ${dorm.width} x 3200`));
  // Lo de dentro sigue en su sitio de la casa: los muebles que no van en el muro oeste no se mueven; la ventana del norte suma lo corrido a su distancia desde el oeste.
  assert.equal(await boxes(), startBoxes);
  assert.equal(dorm.openings.find((o) => o.wall === "north").offset, 1200 + d);
  assert.equal(dorm.openings.find((o) => o.wall === "south").offset, 200);
  // La biblioteca está contra ese muro: se va con él (su distancia desde la izquierda del muro no cambia).
  assert.deepEqual(w.items.find((i) => i.id === "biblioteca"), start.items.find((i) => i.id === "biblioteca"));
  await h.page.waitForFunction((p) => document.getElementById("price-total").textContent !== p, price);
  // Flechas: el muro oeste seleccionado; la izquierda lo saca 10 mm, Mayús y la derecha lo mete 100.
  await clickPlan(h, -50 - d, 2600);
  assert.deepEqual(await h.selection(), { kind: "wall", roomId: "dormitorio", wall: "west" });
  await h.page.keyboard.press("ArrowLeft");
  await h.page.waitForTimeout(300);
  assert.equal(app.readWorld().rooms[0].width, 3600 + d + 10);
  await h.page.keyboard.press("Shift+ArrowRight");
  await h.page.waitForTimeout(300);
  assert.equal(app.readWorld().rooms[0].width, 3600 + d - 90);
  // Esc a mitad de un arrastre: nada cambia, ni en el archivo ni en lo que se ve.
  const mid = JSON.stringify(app.readWorld().rooms);
  await dragPlan(h, [-50 - d + 90, 2600], [-800, 2600], async () => {
    assert.notEqual(JSON.stringify((await h.world()).rooms), mid, "el arrastre debe correr el muro antes del Esc");
    await h.page.keyboard.press("Escape");
  });
  assert.equal(JSON.stringify(app.readWorld().rooms), mid);
  assert.equal(JSON.stringify((await h.world()).rooms), mid);
  // Deshacer tres veces (dos flechas y el arrastre): todo como estaba.
  for (let i = 0; i < 3; i++) { await h.page.click("#undo"); await h.page.waitForTimeout(250); }
  w = app.readWorld();
  assert.deepEqual(w.rooms, start.rooms);
  assert.deepEqual(w.items, start.items);
  await h.page.waitForFunction((p) => document.getElementById("price-total").textContent === p, price);

  // Con un muro compartido, la vecina se achica lo mismo.
  await h.page.evaluate("window.__handy.select({ kind: 'world' })");
  assert.match(await h.say("baño de 1,5 x 2,2 al este de la cocina"), /compartiendo su muro este/);
  await h.page.evaluate("window.__handy.select({ kind: 'room', roomId: 'cocina' })");
  // Muro este de la Cocina: de x 6800 a 6950.
  await dragPlan(h, [6875, 1200], [7075, 1200]);
  w = app.readWorld();
  const [cocina, bano] = [w.rooms.find((r) => r.id === "cocina"), w.rooms.find((r) => r.id === "bano")];
  assert.ok(cocina.width > 2900 && cocina.width <= 3020, `cocina ${cocina.width}`);
  assert.equal(cocina.width + bano.width, 2800 + 1500);
  assert.equal(bano.origin[0], cocina.origin[0] + cocina.width + 150);
  assert.match(await h.page.textContent("#toast"), /Muro este corrido \d+ mm hacia afuera: Cocina queda de \d+ x 2400; Baño queda de \d+ x 2200\./);
  // Tirar del muro mucho más allá de lo que cabe, de un solo golpe: queda en lo más que cabe (el Baño en 500), no a medio camino.
  const east = cocina.origin[0] + cocina.width + 75;
  await dragPlan(h, [east, 1200], [east + 3000, 1200], undefined, 2);
  w = app.readWorld();
  assert.equal(w.rooms.find((r) => r.id === "bano").width, 500);
  assert.equal(w.rooms.find((r) => r.id === "cocina").width, 2800 + 1500 - 500);
  assert.match(await h.page.textContent("#toast"), /Muro este corrido \d+ mm hacia afuera: Cocina queda de 3800 x 2400; Baño queda de 500 x 2200\. Así Baño .*lo mínimo son 500 mm por lado: corre el muro hasta \d+ mm hacia afuera\./);
});

test("plano: el nombre del recinto se puede clicar, las flechas siguen la pantalla, el sol se esconde y Objetos no toca la casa", async ({ h, app }) => {
  await h.page.click("#tab-espacios");
  // Clic y puntero sobre el nombre del recinto: es la habitación.
  const label = await h.page.locator("#plan .plan-label text", { hasText: "Dormitorio" }).boundingBox();
  await h.page.mouse.move(label.x + label.width / 2, label.y + label.height / 2);
  await h.page.waitForTimeout(100);
  assert.equal(await h.page.locator("#plan .plan-hover.plan-room").count(), 1);
  await h.page.mouse.click(label.x + label.width / 2, label.y + label.height / 2);
  assert.deepEqual(await h.selection(), { kind: "room", roomId: "dormitorio" });
  // El Armario va en el muro este: abajo en la pantalla es hacia el sur, a lo largo de ese muro. A los lados no hace nada, ni lo sube.
  const box = await h.page.evaluate(() => window.__handy.planBox({ kind: "item", itemId: "armario" }));
  await h.page.mouse.click(box.x + box.w / 2, box.y + box.h / 2);
  assert.deepEqual(await h.selection(), { kind: "item", itemId: "armario" });
  const armario = () => { const i = app.readWorld().items.find((x) => x.id === "armario"); return [i.offset, i.elevation]; };
  const [offset] = armario();
  await h.page.keyboard.press("Shift+ArrowDown");
  await h.page.waitForTimeout(300);
  assert.deepEqual(armario(), [offset + 100, 0]);
  for (const key of ["Shift+ArrowRight", "Shift+ArrowLeft"]) await h.page.keyboard.press(key);
  await h.page.keyboard.press("Shift+ArrowUp");
  await h.page.waitForTimeout(300);
  assert.deepEqual(armario(), [offset, 0]);

  // El sol se ve en 3D: en el plano su panel no está, y vuelve al pasar a 3D.
  await h.page.click("#tab-muebles");
  await h.say("estamos en Bogotá");
  await h.say("sol a las 3 pm");
  assert.equal(await h.page.isVisible("#sunbar"), true);
  await h.page.click("#tab-espacios");
  assert.equal(await h.page.isVisible("#sunbar"), false);
  await h.page.click("#mode-3d");
  assert.equal(await h.page.isVisible("#sunbar"), true);

  // En Objetos no se ve la casa: Supr, las flechas y R no cambian nada de lo que quedó seleccionado.
  await h.page.click("#tab-muebles");
  await h.pick("Bajo 1");
  const before = JSON.stringify(app.readWorld().items);
  await h.page.click("#tab-objetos");
  await h.page.click("#objects .objects-card p");
  for (const key of ["Delete", "ArrowRight", "ArrowUp", "r"]) await h.page.keyboard.press(key);
  await h.page.waitForTimeout(400);
  assert.equal(JSON.stringify(app.readWorld().items), before);
  assert.equal(await h.page.isVisible("#toast"), false);
});

test("cabecera y herramientas del plano: todo cabe a lo ancho, Plano/3D no tapan los avisos y la barra de herramientas no tapa muros", async ({ h, app }) => {
  for (const width of [1440, 1280, 1100, 1024, 1000, 900]) {
    await h.page.setViewportSize({ width, height: 800 });
    await h.page.click("#tab-espacios");
    await h.page.waitForTimeout(150);
    const m = await h.page.evaluate(() => {
      const r = (id) => document.getElementById(id).getBoundingClientRect();
      const theme = r("theme"), tools = r("plan-tools"), issues = r("issues");
      const cross = Math.max(0, Math.min(tools.right, issues.right) - Math.max(tools.left, issues.left)) * Math.max(0, Math.min(tools.bottom, issues.bottom) - Math.max(tools.top, issues.top));
      return { scroll: document.documentElement.scrollWidth, inner: innerWidth, theme: theme.right, cross, issues: issues.height };
    });
    assert.ok(m.scroll <= m.inner, `a ${width} px la página se desplaza a los lados (${m.scroll})`);
    assert.ok(m.theme <= m.inner, `a ${width} px el botón Tema queda fuera (${m.theme})`);
    assert.ok(m.issues > 0, "la casa de ejemplo trae avisos");
    assert.equal(m.cross, 0, `a ${width} px las herramientas del plano tapan los avisos`);
  }
  // Ver todo con una casa ancha: ningún punto de sus muros queda bajo la barra Seleccionar/Puerta/…; un clic ahí pone la ventana, no cambia de herramienta.
  await h.page.setViewportSize({ width: 1440, height: 900 });
  const w = app.readWorld();
  w.rooms = [{ id: "sala", name: "Sala", origin: [0, 0], width: 6000, depth: 4500, height: 2400, wallThickness: { north: 150, east: 150, south: 150, west: 150 }, openings: [] }];
  w.items = [];
  app.writeWorld(w);
  await h.page.waitForFunction("window.__handy.getWorld().rooms.length === 1", null, { timeout: 8000 });
  await h.page.click("#frame");
  await h.page.waitForTimeout(200);
  const under = await h.page.evaluate(() => {
    const bar = document.getElementById("plan-draw").getBoundingClientRect(), out = [];
    for (let x = -150; x <= 6150; x += 100) for (const z of [-150, 0, 4500, 4650]) {
      const p = window.__handy.planPoint(x, z);
      if (p.x >= bar.left && p.x <= bar.right && p.y >= bar.top && p.y <= bar.bottom) out.push([x, z]);
    }
    for (let z = -150; z <= 4650; z += 100) for (const x of [-150, 0, 6000, 6150]) {
      const p = window.__handy.planPoint(x, z);
      if (p.x >= bar.left && p.x <= bar.right && p.y >= bar.top && p.y <= bar.bottom) out.push([x, z]);
    }
    return out;
  });
  assert.deepEqual(under, [], "Ver todo deja muros bajo la barra de herramientas del plano");
  await h.page.keyboard.press("w");
  await clickPlan(h, 4800, -75);
  assert.equal(await tool(h), "window");
  assert.equal(app.readWorld().rooms[0].openings.length, 1);
});

test("descargar plano: un SVG válido con los nombres de los recintos", async ({ h }) => {
  await h.page.click("#tab-espacios");
  const [download] = await Promise.all([h.page.waitForEvent("download"), h.page.click("#download-plan")]);
  assert.match(download.suggestedFilename(), /^apartamento-demo-plano\.svg$/);
  const svg = readFileSync(await download.path(), "utf8");
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, />Dormitorio · 11,52 m²</);
  assert.match(svg, />Cocina · 6,72 m²</);
  assert.match(svg, />Apartamento demo</);
  assert.match(svg, />1 m</);
  const ok = await h.page.evaluate((text) => { const doc = new DOMParser().parseFromString(text, "image/svg+xml"); return !doc.querySelector("parsererror") && doc.documentElement.querySelectorAll("[data-sel]").length; }, svg);
  assert.ok(ok > 10, "el SVG debe leerse sin errores y traer sus elementos seleccionables");
});

async function hoverPlan(h, x, z) {
  const p = await h.page.evaluate(([a, b]) => window.__handy.planPoint(a, b), [x, z]);
  await h.page.mouse.move(p.x, p.y);
  await h.page.waitForTimeout(80);
}
const ghost = (h) => h.page.evaluate("window.__handy.ghost()");
const tool = (h) => h.page.evaluate("window.__handy.tool()");

test("herramienta Puerta: el fantasma sigue al puntero sobre el muro, el clic la pone y la selecciona, Deshacer la quita; sobre otra abertura no", async ({ h, app }) => {
  await h.page.click("#tab-espacios");
  assert.equal(await h.page.isVisible("#plan-draw"), true);
  assert.match(await h.page.getAttribute('#plan-draw [data-tool="door"]', "title"), /\(P\)/);
  await h.page.click('#plan-draw [data-tool="door"]');
  assert.equal(await tool(h), "door");
  assert.equal(await h.page.getAttribute('#plan-draw [data-tool="door"]', "aria-pressed"), "true");
  assert.match(await h.page.getAttribute("#plan", "class"), /tool-opening/);
  // Muro oeste de la Cocina: banda de x 3850 a 4000. En x 3960 el puntero está del lado de la Cocina; z 1503 es 897 desde la izquierda (el sur).
  await hoverPlan(h, 3960, 1503);
  let g = await ghost(h);
  assert.deepEqual({ room: g.roomId, wall: g.wall, offset: g.offset, width: g.width, swing: g.swing, hinge: g.hinge, problem: g.problem }, { room: "cocina", wall: "west", offset: 500, width: 800, swing: "in", hinge: "left", problem: undefined });
  assert.equal(await h.page.locator("#plan #plan-ghost .plan-swing").count(), 1);
  assert.match(await h.page.textContent("#plan-live"), /Puerta 800 · 500 desde la izquierda · 1\.100 hasta la derecha · abre hacia Cocina/);
  // Del otro lado de la banda abre hacia afuera (no hay vecina).
  await hoverPlan(h, 3870, 1503);
  assert.deepEqual([(await ghost(h)).swing, (await ghost(h)).into], ["out", null]);
  // Clic del lado de la Cocina: la crea ahí, seleccionada, abriendo hacia dentro; la herramienta sigue puesta.
  await hoverPlan(h, 3960, 1503);
  await clickPlan(h, 3960, 1503);
  let cocina = app.readWorld().rooms.find((r) => r.id === "cocina");
  const door = cocina.openings.find((o) => o.type === "door");
  assert.deepEqual({ wall: door.wall, offset: door.offset, width: door.width, height: door.height, hinge: door.hinge, swing: door.swing }, { wall: "west", offset: 500, width: 800, height: 2050, hinge: "left", swing: "in" });
  assert.deepEqual(await h.selection(), { kind: "opening", roomId: "cocina", openingId: door.id });
  assert.equal(await tool(h), "door");
  assert.match(await h.page.textContent("#toast"), /Puerta de 800 x 2\.050 mm en el muro oeste de Cocina, a 500 mm de la izquierda\. Abre hacia Cocina, bisagra a la izquierda mirando desde Cocina\./);
  // De 2400 − 500 − 800 = 1100 a 1900 desde el norte; bisagra en el sur (z 1900) y la hoja hacia el este.
  assert.match(await planText(h), /<line class="plan-leaf" x1="4000" y1="1900" x2="4800" y2="1900"/);
  // Sobre esa puerta: rojo, con el motivo, y el clic no hace nada.
  await hoverPlan(h, 3930, 1500);
  g = await ghost(h);
  assert.match(g.problem, /^Se monta sobre la puerta que va de 500 a 1300 mm en ese muro\.$/);
  assert.equal(await h.page.locator("#plan #plan-ghost.plan-bad").count(), 1);
  assert.match(await h.page.getAttribute("#plan-live", "class"), /bad/);
  await clickPlan(h, 3930, 1500);
  assert.equal(app.readWorld().rooms.find((r) => r.id === "cocina").openings.length, 3);
  // Sobre el paso del muro sur de la Cocina, tampoco.
  await hoverPlan(h, 4500, 2475);
  assert.match((await ghost(h)).problem, /^Se monta sobre el paso/);
  // Deshacer: una sola entrada se lleva la puerta.
  await h.page.click("#undo");
  await h.page.waitForTimeout(300);
  cocina = app.readWorld().rooms.find((r) => r.id === "cocina");
  assert.equal(cocina.openings.some((o) => o.type === "door"), false);
});

test("lado y sentido: Cambiar bisagra y Abrir al otro lado cambian el arco y el modelo, corrediza lo quita, y el aviso door-swing va y viene", async ({ h, app }) => {
  const w = app.readWorld();
  // Puerta en el muro oeste de la Cocina, de z 600 a 1400 (bisagra al sur, en z 1400), y un taburete suelto en x 4600…4800, z 1300…1400:
  // a 600 de esa bisagra, dentro del barrido; a 922 de la otra punta (z 600), fuera.
  w.rooms.find((r) => r.id === "cocina").openings.push({ id: "door-west", wall: "west", type: "door", offset: 1000, width: 800, height: 2050, sill: 0 });
  w.items.push({ id: "taburete", name: "Taburete", roomId: "cocina", kind: "cabinet", params: { width: 200, height: 450, depth: 100, shelves: 0 }, wall: "south", offset: 2000, elevation: 0, gap: 1000 });
  app.writeWorld(w);
  await h.page.waitForFunction("window.__handy.getWorld().items.some(i => i.id === 'taburete')", null, { timeout: 8000 });
  await h.page.click("#tab-espacios");
  await h.page.evaluate("window.__handy.select({ kind: 'room', roomId: 'cocina' })");
  assert.match(await h.page.textContent("#props"), /Taburete queda donde abre la puerta del muro oeste de Cocina: la puerta no abre entera\./);
  assert.match(await planText(h), /class="plan-opening plan-door plan-clash"/);
  assert.equal(await h.page.locator("#plan .plan-clash .plan-sweep").count(), 1);
  // En 3D, el barrido de cada puerta que gira se marca en el piso.
  assert.deepEqual((await h.page.evaluate("window.__handy.swingMarks()")).sort(), ["cocina:door-west", "dormitorio:door-south"]);
  // Clic en la puerta: el panel trae sus botones.
  await clickPlan(h, 3925, 1000);
  assert.deepEqual(await h.selection(), { kind: "opening", roomId: "cocina", openingId: "door-west" });
  assert.match(await h.page.textContent("#door-side"), /Abre hacia Cocina, bisagra a la izquierda mirando desde Cocina\./);
  // Sus avisos: lo que estorba al abrirla, que sus botones resuelven.
  assert.match(await h.page.textContent("#props"), /Avisos \(1\)Taburete queda donde abre la puerta del muro oeste de Cocina/);
  await h.page.click('#props [data-door="cambia la bisagra"]');
  await h.page.waitForTimeout(300);
  assert.deepEqual(await h.selection(), { kind: "opening", roomId: "cocina", openingId: "door-west" });
  assert.match(await h.page.textContent("#props"), /Sin avisos aquí\./);
  let door = () => app.readWorld().rooms.find((r) => r.id === "cocina").openings.find((o) => o.id === "door-west");
  assert.equal(door().hinge, "right");
  assert.match(await planText(h), /<line class="plan-leaf" x1="4000" y1="600" x2="4800" y2="600"/);
  // La bisagra pasó a donde el taburete no toca: el aviso se va.
  assert.doesNotMatch(await planText(h), /plan-door plan-clash/);
  await h.page.evaluate("window.__handy.select({ kind: 'room', roomId: 'cocina' })");
  assert.doesNotMatch(await h.page.textContent("#props"), /queda donde abre/);
  // Abrir al otro lado: hacia afuera, desde la cara de afuera del muro (x 3850), con la hoja hacia el oeste.
  await clickPlan(h, 3925, 1000);
  await h.page.click('#props [data-door="que abra para el otro lado"]');
  await h.page.waitForTimeout(300);
  assert.equal(door().swing, "out");
  assert.match(await planText(h), /<line class="plan-leaf" x1="3850" y1="600" x2="3050" y2="600"/);
  // Teclas: F cambia la bisagra y Mayús+F abre al otro lado (sin estar escribiendo en la barra).
  await h.page.keyboard.press("Escape");
  await h.page.keyboard.press("f");
  await h.page.waitForTimeout(300);
  assert.equal(door().hinge, "left");
  await h.page.keyboard.press("Shift+F");
  await h.page.waitForTimeout(300);
  assert.equal(door().swing, "in");
  // De vuelta hacia dentro con la bisagra al sur: el taburete vuelve a estorbar.
  assert.match(await planText(h), /plan-door plan-clash/);
  // Corrediza: sin arco; el botón dice Batiente y Abrir al otro lado no se puede.
  const arcs = (await planText(h)).match(/class="plan-swing"/g).length;
  assert.match(await h.say("que sea corrediza"), /Puerta del muro oeste: corrediza, la hoja corre hacia la izquierda mirando desde Cocina\./);
  assert.equal(door().swing, "slide");
  const svg = await planText(h);
  assert.equal(svg.match(/class="plan-swing"/g).length, arcs - 1);
  assert.match(svg, /class="plan-leaf plan-slide"/);
  assert.doesNotMatch(svg, /plan-door plan-clash/);
  assert.equal(await h.page.isDisabled('#props [data-door="que abra para el otro lado"]'), true);
  assert.deepEqual(await h.page.evaluate("window.__handy.swingMarks()"), ["dormitorio:door-south"]);
  assert.equal(await h.page.locator('#props [data-door="que gire"]').count(), 1);
});

test("herramienta Habitación: dibujada pegada al muro este de la Cocina comparte ese muro, encima de otra no se crea, y Deshacer la quita", async ({ h, app }) => {
  await h.page.click("#tab-espacios");
  await h.page.click('#plan-draw [data-tool="room"]');
  assert.match(await h.page.getAttribute("#plan", "class"), /tool-room/);
  // Encima de la Cocina: rojo con el motivo, y al soltar no se crea nada.
  await dragPlan(h, [4500, 500], [6000, 2000], async () => {
    const g = await ghost(h);
    assert.equal(g.problem, "Se monta sobre Cocina.");
    assert.equal(await h.page.locator("#plan #plan-ghost.plan-bad").count(), 1);
  });
  assert.equal(app.readWorld().rooms.length, 2);
  // Desde la cara de afuera del muro este de la Cocina (x 6950; el imán la toma a 13 mm) hasta x 8500: comparte ese muro.
  await dragPlan(h, [6963, 400], [8500, 2000], async () => {
    const g = await ghost(h);
    assert.deepEqual([g.rect, g.problem, g.contacts.map((c) => [c.roomId, c.side, c.shift])], [{ x0: 6950, z0: 400, x1: 8500, z1: 2000 }, undefined, [["cocina", "east", 400]]]);
    assert.match(await h.page.textContent("#plan-live"), /^1\.550 x 1\.600 · comparte el muro oeste con Cocina$/);
  });
  const w = app.readWorld();
  const made = w.rooms.find((r) => r.id === "habitacion-3");
  assert.deepEqual({ name: made.name, origin: made.origin, width: made.width, depth: made.depth, t: made.wallThickness }, { name: "Habitación 3", origin: [6950, 400], width: 1550, depth: 1600, t: { north: 150, east: 150, south: 150, west: 0 } });
  assert.deepEqual(await h.selection(), { kind: "room", roomId: "habitacion-3" });
  assert.equal(await h.page.inputValue("#cmd-input"), "llámala ");
  assert.match(await h.page.textContent("#toast"), /Habitación 3: 1550 x 1600 mm; comparte su muro oeste con Cocina\./);
  assert.match(await h.say("llámala Estudio"), /Habitación 3 ahora se llama Estudio/);
  // Una puerta en el muro compartido, puesta desde el Estudio, se ve desde las dos.
  await h.page.keyboard.press("Escape");
  await h.page.evaluate("window.__handy.select({ kind: 'wall', roomId: 'habitacion-3', wall: 'west' })");
  assert.match(await h.say("puerta de 80 x 205 a 30 cm de la derecha"), /Puerta de 800 x 2050 mm en el muro oeste, a 500 mm de la izquierda/);
  await h.page.evaluate("window.__handy.select({ kind: 'wall', roomId: 'cocina', wall: 'east' })");
  // Desde la Cocina, la puerta va de 700 a 1500 de su muro este (400 + 1600 − 500 − 800 = 700).
  assert.match(await h.page.textContent("#props"), /Compartido conEstudio/);
  assert.match(await h.page.textContent("#props"), /Tramos libres0–700 · 1\.500–2\.400/);
  assert.equal((await planText(h)).match(/class="plan-swing"/g).length, 2);
  // Deshacer tres veces (la puerta, el nombre y la habitación): como estaba.
  for (let i = 0; i < 3; i++) { await h.page.click("#undo"); await h.page.waitForTimeout(250); }
  assert.equal(app.readWorld().rooms.length, 2);
});

test("herramientas Ventana y Paso con el teclado; Esc vuelve a Seleccionar; en 3D las herramientas no están", async ({ h, app }) => {
  await h.page.click("#tab-espacios");
  // Las teclas sirven cuando no se escribe en la barra.
  await h.page.click("#plan-draw [data-tool=\"select\"]");
  await h.page.keyboard.press("w");
  assert.equal(await tool(h), "window");
  // Muro sur del Dormitorio (z 3200…3300), en x 1500: 2100 desde la izquierda (el este), centrada: de 1500 a 2700, antepecho 1000.
  await hoverPlan(h, 1500, 3230);
  assert.match(await h.page.textContent("#plan-live"), /^Ventana 1\.200 · 1\.500 desde la izquierda · 900 hasta la derecha$/);
  await clickPlan(h, 1500, 3230);
  const win = app.readWorld().rooms[0].openings.find((o) => o.type === "window" && o.wall === "south");
  assert.deepEqual({ offset: win.offset, width: win.width, height: win.height, sill: win.sill, hinge: win.hinge, swing: win.swing }, { offset: 1500, width: 1200, height: 1000, sill: 1000, hinge: undefined, swing: undefined });
  await h.page.keyboard.press("a");
  assert.equal(await tool(h), "pass");
  // Muro este de la Cocina (x 6800…6950), en z 1200: centrado en 1200, de 750 a 1650.
  await clickPlan(h, 6880, 1200);
  const pass = app.readWorld().rooms[1].openings.find((o) => o.type === "pass" && o.wall === "east");
  assert.deepEqual([pass.offset, pass.width, pass.height], [750, 900, 2100]);
  assert.deepEqual(await h.selection(), { kind: "opening", roomId: "cocina", openingId: pass.id });
  // Esc vuelve a Seleccionar.
  await h.page.keyboard.press("Escape");
  assert.equal(await tool(h), "select");
  assert.equal(await h.page.getAttribute('#plan-draw [data-tool="select"]', "aria-pressed"), "true");
  assert.doesNotMatch(await h.page.getAttribute("#plan", "class") ?? "", /tool-/);
  // Con Seleccionar, un clic selecciona como siempre.
  await clickPlan(h, 3925, 2000);
  assert.deepEqual(await h.selection(), { kind: "wall", roomId: "cocina", wall: "west" });
  // En 3D no hay herramientas: las teclas no hacen nada.
  await h.page.click("#mode-3d");
  assert.equal(await h.page.isVisible("#plan-draw"), false);
  await h.page.click("#view canvas", { position: { x: 5, y: 5 } }).catch(() => {});
  await h.page.keyboard.press("Escape");
  await h.page.keyboard.press("p");
  assert.equal(await tool(h), "select");
  // Al volver al plano con una herramienta puesta y pasar a Muebles, vuelve a Seleccionar.
  await h.page.click("#mode-plan");
  await h.page.click('#plan-draw [data-tool="room"]');
  await h.page.click("#tab-muebles");
  assert.equal(await tool(h), "select");
});

// ---------- Recintos: recortes, muros interiores y trasladar habitaciones ----------

const WALLS150 = { north: 150, east: 150, south: 150, west: 150 };
/** Deja en el mundo solo estas habitaciones (y estos muebles) y espera a que el visor las cargue. */
async function onlyRooms(h, app, rooms, items = []) {
  const w = app.readWorld();
  w.rooms = rooms; w.items = items;
  app.writeWorld(w);
  await h.page.waitForFunction((n) => { const w = window.__handy.getWorld(); return w.rooms.length === n.length && w.rooms.every((r, i) => r.id === n[i]); }, rooms.map((r) => r.id), { timeout: 8000 });
  await h.page.click("#tab-espacios");
  await h.page.click("#frame");
  await h.page.waitForTimeout(200);
}
const sala5x4 = (extra = {}) => ({ id: "sala", name: "Sala", origin: [0, 0], width: 5000, depth: 4000, height: 2400, wallThickness: { ...WALLS150 }, openings: [], ...extra });

test("herramienta Recorte: en la esquina noreste de una habitación de 5 x 4 hace una L; lejos de los muros se ve rojo y no crea nada; Deshacer lo quita", async ({ h, app }) => {
  await onlyRooms(h, app, [sala5x4()]);
  await h.page.click('#plan-draw [data-tool="cutout"]');
  assert.equal(await tool(h), "cutout");
  assert.match(await h.page.getAttribute("#plan", "class"), /tool-cutout/);
  // Lejos de los muros: rojo con el motivo, y al soltar no se crea nada.
  await dragPlan(h, [1500, 1500], [2500, 2500], async () => {
    assert.equal((await ghost(h)).problem, "Un recorte va pegado a un muro. Para una columna suelta, dilo con palabras.");
    assert.equal(await h.page.locator("#plan #plan-ghost.plan-bad").count(), 1);
    assert.match(await h.page.textContent("#plan-live"), /^Un recorte va pegado a un muro/);
  });
  assert.equal(app.readWorld().rooms[0].blocks, undefined);
  // De (3000, 1500) a la esquina noreste (el imán la toma a 15 mm de los muros): 2000 x 1500, y dice que queda en L.
  await dragPlan(h, [3000, 1500], [4985, 15], async () => {
    const g = await ghost(h);
    assert.deepEqual([g.rect, g.problem, g.shape], [{ x: 3000, z: 0, width: 2000, depth: 1500 }, undefined, "L"]);
    assert.equal(await h.page.textContent("#plan-live"), "Recorte 2.000 x 1.500 · queda en L");
  });
  assert.deepEqual(app.readWorld().rooms[0].blocks, [{ id: "recorte", name: "Recorte", x: 3000, z: 0, width: 2000, depth: 1500 }]);
  assert.deepEqual(await h.selection(), { kind: "block", roomId: "sala", blockId: "recorte" });
  assert.match(await h.page.textContent("#toast"), /Recorte de 2\.000 x 1\.500 mm en Sala, a 3\.000 del muro oeste y 0 del muro norte\. Sala queda en L\./);
  // El plano dibuja el piso con el contorno en L, y las cotas de las dos caras del recorte.
  const svg = await planText(h);
  assert.match(svg, /data-shape="L"/);
  assert.match(svg, /<path d="M0 0L3000 0L3000 1500L5000 1500L5000 4000L0 4000Z">/);
  assert.equal((svg.match(/data-block="recorte"/g) ?? []).length, 2);
  assert.equal(await tool(h), "cutout");
  // Deshacer lo quita: una sola entrada.
  await h.page.click("#undo");
  await h.page.waitForTimeout(300);
  assert.equal(app.readWorld().rooms[0].blocks, undefined);
  assert.doesNotMatch(await planText(h), /data-shape=/);
});

test("editar recortes en el plano: se arrastra a lo largo de su muro, un tirador lo estira, contra una puerta se queda en lo último que cabe y Esc cancela", async ({ h, app }) => {
  // Puerta en el muro norte de x 3500 a 4300; recorte pegado al muro norte de x 1000 a 2500, 1000 de fondo.
  await onlyRooms(h, app, [sala5x4({ openings: [{ id: "door-north", wall: "north", type: "door", offset: 3500, width: 800, height: 2050, sill: 0 }], blocks: [{ id: "recorte", name: "Recorte", x: 1000, z: 0, width: 1500, depth: 1000 }] })]);
  await h.page.evaluate("window.__handy.select({ kind: 'block', roomId: 'sala', blockId: 'recorte' })");
  await h.page.waitForTimeout(150);
  // Tiene tiradores en los lados que no tocan un muro: oeste, este y sur.
  assert.equal(await h.page.locator("#plan-handles [data-handle]").count(), 3);
  // Arrastrarlo 500 al este y 400 al sur: no se despega del muro norte, solo corre a lo largo.
  await dragPlan(h, [1750, 500], [2250, 900]);
  let b = app.readWorld().rooms[0].blocks[0];
  assert.deepEqual([b.x, b.z, b.width, b.depth], [1500, 0, 1500, 1000]);
  assert.match(await h.page.textContent("#toast"), /^Recorte: 1\.500 x 1\.000 mm, a 1\.500 del muro oeste y 0 del muro norte\. Sala queda en U\./);
  // El tirador sur lo estira hasta z 1500.
  const s = await h.page.evaluate("window.__handy.handlePoint('south')");
  const to = await h.page.evaluate("window.__handy.planPoint(2250, 1500)");
  await h.page.mouse.move(s.x, s.y); await h.page.mouse.down();
  for (let i = 1; i <= 8; i++) await h.page.mouse.move(s.x, s.y + ((to.y - s.y) * i) / 8);
  await h.page.waitForTimeout(150);
  assert.match(await h.page.textContent("#plan-live"), /^Recorte 1\.500 x 1\.500/);
  await h.page.mouse.up(); await h.page.waitForTimeout(400);
  b = app.readWorld().rooms[0].blocks[0];
  assert.deepEqual([b.x, b.z, b.width, b.depth], [1500, 0, 1500, 1500]);
  // Hacia la puerta: se queda en lo último que cabe, pegado a ella (x 2000: su lado este en 3500), y dice por qué.
  await dragPlan(h, [2250, 700], [4250, 700], async () => {
    assert.match(await h.page.textContent("#plan-live"), /taparía la puerta del muro norte/);
    assert.equal(await h.page.locator("#plan #plan-ghost.plan-bad").count(), 1);
  });
  b = app.readWorld().rooms[0].blocks[0];
  assert.deepEqual([b.x, b.z], [2000, 0]);
  assert.match(await h.page.textContent("#toast"), /Recorte taparía la puerta del muro norte\./);
  // Esc durante un arrastre: queda como estaba.
  const before = JSON.stringify(app.readWorld().rooms);
  const a = await h.page.evaluate("window.__handy.planPoint(2750, 700)"), c = await h.page.evaluate("window.__handy.planPoint(2000, 700)");
  await h.page.mouse.move(a.x, a.y); await h.page.mouse.down();
  for (let i = 1; i <= 6; i++) await h.page.mouse.move(a.x + ((c.x - a.x) * i) / 6, a.y);
  await h.page.waitForTimeout(150);
  assert.equal((await h.world()).rooms[0].blocks[0].x, 1250);
  await h.page.keyboard.press("Escape");
  await h.page.mouse.up(); await h.page.waitForTimeout(300);
  assert.equal((await h.world()).rooms[0].blocks[0].x, 2000);
  assert.equal(JSON.stringify(app.readWorld().rooms), before);
  // Cada arrastre es una entrada de Deshacer: tres veces y vuelve al principio.
  for (let i = 0; i < 3; i++) { await h.page.click("#undo"); await h.page.waitForTimeout(250); }
  b = app.readWorld().rooms[0].blocks[0];
  assert.deepEqual([b.x, b.z, b.width, b.depth], [1000, 0, 1500, 1000]);
});

test("herramienta Muro: un tabique vertical de 2 m desde el muro norte crea un macizo de 100 de grosor, el piso libre baja y Deshacer lo quita", async ({ h, app }) => {
  await onlyRooms(h, app, [sala5x4()]);
  assert.match(await planText(h), /Sala · 20,00 m²/);
  await h.page.keyboard.press("m");
  assert.equal(await tool(h), "wall");
  // Desde 20 mm del muro norte (el imán lo pega a él) hasta z 2000, en x 1550: de x 1500 a 1600.
  await dragPlan(h, [1550, 20], [1552, 2000], async () => {
    const g = await ghost(h);
    assert.deepEqual([g.rect, g.problem, g.splits], [{ x: 1500, z: 0, width: 100, depth: 2000 }, undefined, false]);
    assert.equal(await h.page.textContent("#plan-live"), "Muro 2.000 · 1.500 del muro oeste · 3.400 del muro este");
  });
  assert.deepEqual(app.readWorld().rooms[0].blocks, [{ id: "muro-interior", name: "Muro interior", x: 1500, z: 0, width: 100, depth: 2000, kind: "wall" }]);
  assert.deepEqual(await h.selection(), { kind: "block", roomId: "sala", blockId: "muro-interior" });
  const svg = await planText(h);
  assert.match(svg, /Sala · 19,80 m²/);
  assert.match(svg, /class="plan-block plan-partition plan-selected"/);
  // Más corto que 300: rojo.
  await dragPlan(h, [3000, 2000], [3200, 2010], async () => { assert.match((await ghost(h)).problem, /al menos 300 mm de largo/); });
  assert.equal(app.readWorld().rooms[0].blocks.length, 1);
  await h.page.click("#undo");
  await h.page.waitForTimeout(300);
  assert.equal(app.readWorld().rooms[0].blocks, undefined);
  assert.match(await planText(h), /Sala · 20,00 m²/);
});

test("trasladar una habitación: arrastrar la suelta la mueve con sus muebles, las flechas 10 mm, la pegada se queda a lo largo y lo dice, y Deshacer la devuelve", async ({ h, app }) => {
  const bano = { id: "bano", name: "Baño", origin: [5150, 0], width: 1500, depth: 2200, height: 2400, wallThickness: { ...WALLS150, west: 0 }, openings: [] };
  const estudio = { id: "estudio", name: "Estudio", origin: [8000, 0], width: 3000, depth: 3000, height: 2400, wallThickness: { ...WALLS150 }, openings: [] };
  const mesa = { id: "mesa", name: "Mesa", roomId: "estudio", kind: "cabinet", params: { width: 800, height: 750, depth: 500 }, wall: "north", offset: 200, elevation: 0 };
  await onlyRooms(h, app, [sala5x4(), bano, estudio], [mesa]);
  await h.page.evaluate("window.__handy.select({ kind: 'room', roomId: 'estudio' })");
  await h.page.waitForTimeout(150);
  await dragPlan(h, [9500, 2000], [10500, 2003], async () => {
    assert.equal(await h.page.textContent("#plan-live"), "Estudio · 1.000 al este");
    assert.equal(await h.page.locator("#plan #plan-ghost .plan-was").count(), 1);
  });
  let w = app.readWorld();
  assert.deepEqual(w.rooms[2].origin, [9000, 0]);
  // El mueble se mide desde su habitación: va con ella sin cambiar.
  assert.deepEqual([w.items[0].wall, w.items[0].offset], ["north", 200]);
  assert.deepEqual((await h.page.evaluate("window.__handy.itemBoxes()")).mesa, [9200, 0, 10000, 500]);
  assert.equal(await h.page.textContent("#toast"), "Estudio se movió 1000 mm al este.");
  // Flechas: 10 mm.
  await h.page.keyboard.press("ArrowRight");
  await h.page.waitForTimeout(300);
  assert.deepEqual(app.readWorld().rooms[2].origin, [9010, 0]);
  // El Baño se apoya en el muro este de la Sala: arrastrado en diagonal, no se despega; se queda a lo largo del muro y lo dice.
  await h.page.evaluate("window.__handy.select({ kind: 'room', roomId: 'bano' })");
  await h.page.waitForTimeout(150);
  await dragPlan(h, [5900, 1000], [6400, 1300], async () => {
    assert.match(await h.page.textContent("#plan-live"), /^Baño · 300 al sur · Baño comparte su muro oeste con Sala/);
  });
  assert.deepEqual(app.readWorld().rooms[1].origin, [5150, 300]);
  assert.match(await h.page.textContent("#toast"), /^Baño se movió 300 mm al sur\. Baño comparte su muro oeste con Sala\. Para moverla sola, tiene que seguir pegada/);
  // Deshacer tres veces: todo donde estaba.
  for (let i = 0; i < 3; i++) { await h.page.click("#undo"); await h.page.waitForTimeout(250); }
  w = app.readWorld();
  assert.deepEqual(w.rooms.map((r) => r.origin), [[0, 0], [5150, 0], [8000, 0]]);
});

test("tiradores y reglas al editar: miden lo mismo con la rueda, un muro interior estirado de muro a muro avisa que parte la habitación y un recorte del Baño no tapa la puerta de la Sala", async ({ h, app }) => {
  const muro = { id: "muro-interior", name: "Muro interior", x: 3500, z: 0, width: 100, depth: 2000, kind: "wall" };
  await onlyRooms(h, app, [sala5x4({ blocks: [{ id: "columna", name: "Columna", x: 2000, z: 2000, width: 300, depth: 300 }, muro] })]);
  await h.page.evaluate("window.__handy.select({ kind: 'block', roomId: 'sala', blockId: 'columna' })");
  await h.page.waitForTimeout(150);
  const handlePx = () => h.page.evaluate(() => document.querySelector('#plan-handles [data-handle="east"]').getBoundingClientRect().width);
  const first = await handlePx();
  assert.ok(first > 7 && first < 11, `tirador de ${first} px`);
  // Con la rueda, hacia adentro y hacia afuera: el tirador sigue de unos 9 px.
  const c = await h.page.evaluate("window.__handy.planPoint(2150, 2150)");
  await h.page.mouse.move(c.x, c.y);
  for (let i = 0; i < 12; i++) { await h.page.mouse.wheel(0, -100); await h.page.waitForTimeout(20); }
  await h.page.waitForTimeout(150);
  assert.ok(Math.abs((await handlePx()) - first) < 1, `al acercar, ${await handlePx()} px`);
  for (let i = 0; i < 30; i++) { await h.page.mouse.wheel(0, 100); await h.page.waitForTimeout(20); }
  await h.page.waitForTimeout(150);
  assert.ok(Math.abs((await handlePx()) - first) < 1, `al alejar, ${await handlePx()} px`);
  await h.page.click("#frame");
  await h.page.waitForTimeout(200);
  // El muro interior, estirado con su tirador sur hasta el muro sur: llega de muro a muro y el aviso lo dice.
  await h.page.evaluate("window.__handy.select({ kind: 'block', roomId: 'sala', blockId: 'muro-interior' })");
  await h.page.waitForTimeout(150);
  const s = await h.page.evaluate("window.__handy.handlePoint('south')"), to = await h.page.evaluate("window.__handy.planPoint(3550, 3990)");
  await h.page.mouse.move(s.x, s.y); await h.page.mouse.down();
  for (let i = 1; i <= 10; i++) await h.page.mouse.move(s.x, s.y + ((to.y - s.y) * i) / 10);
  await h.page.waitForTimeout(150);
  await h.page.mouse.up(); await h.page.waitForTimeout(400);
  assert.deepEqual(app.readWorld().rooms[0].blocks[1], { ...muro, depth: 4000 });
  assert.match(await h.page.textContent("#toast"), /^Muro interior: 100 x 4\.000 mm, a 3\.500 del muro oeste y 0 del muro norte\. Este muro parte Sala en dos\./);
  // El Baño se apoya en el muro este de la Sala; la puerta de la Sala le da en z 500…1300 de su muro oeste. Su recorte, arrastrado al
  // norte por ese muro, se queda en lo último que cabe (z 1300), en rojo y con el motivo.
  const bano = { id: "bano", name: "Baño", origin: [5150, 0], width: 1500, depth: 2200, height: 2400, wallThickness: { ...WALLS150, west: 0 }, openings: [], blocks: [{ id: "recorte", name: "Recorte", x: 0, z: 1500, width: 600, depth: 500 }] };
  await onlyRooms(h, app, [sala5x4({ openings: [{ id: "door-east", wall: "east", type: "door", offset: 500, width: 800, height: 2050, sill: 0 }] }), bano]);
  await h.page.evaluate("window.__handy.select({ kind: 'block', roomId: 'bano', blockId: 'recorte' })");
  await h.page.waitForTimeout(150);
  await dragPlan(h, [5450, 1750], [5450, 650], async () => {
    assert.match(await h.page.textContent("#plan-live"), /taparía la puerta del muro oeste \(es de Sala\)/);
    assert.equal(await h.page.locator("#plan #plan-ghost.plan-bad").count(), 1);
  });
  const r = app.readWorld().rooms[1].blocks[0];
  assert.deepEqual([r.x, r.z, r.width, r.depth], [0, 1300, 600, 500]);
  assert.match(await h.page.textContent("#toast"), /Recorte taparía la puerta del muro oeste \(es de Sala\)\./);
});

// ---------------------------------------------------------------------------

let failed = 0;
for (const c of cases) {
  if (only && !c.name.includes(only)) continue;
  const app = await startHandy();
  let h;
  try {
    h = await openPage(playwright, app.url);
    await c.fn({ h, app });
    assert.deepEqual(h.errors, [], "errores en la consola del navegador");
    console.log(`  ✓ ${c.name}`);
  } catch (e) {
    failed++;
    console.log(`  ✗ ${c.name}\n      ${String(e.message ?? e).split("\n").slice(0, 6).join("\n      ")}`);
    // La línea de este archivo donde falló, para no adivinar cuál espera se agotó.
    const where = String(e.stack ?? "").split("\n").find((l) => l.includes("run.mjs:"));
    if (where) console.log(`      en ${where.trim().replace(/^at /, "").replace(/.*run\.mjs:/, "run.mjs:").replace(/\)$/, "")}`);
    if (h) await h.page.screenshot({ path: join(app.dir, "fallo.png") }).then(() => console.log(`      captura: ${join(app.dir, "fallo.png")}`)).catch(() => {});
  } finally {
    await h?.close();
    app.stop();
  }
}
console.log(failed ? `\n${failed} de ${cases.length} fallaron` : `\n${cases.length} pruebas de navegador pasaron`);
process.exit(failed ? 1 : 0);
