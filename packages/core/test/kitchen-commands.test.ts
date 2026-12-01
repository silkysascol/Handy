import { describe, expect, it } from "vitest";
import { addFixture, addRoom, buildKitchen, checkWorld, createWorld, describeKitchen, placeCabinet, runCommand, type KitchenOptions, type Selection, type World } from "../src/index.js";

/** Cuarto "Cocina" de 4 x 3 con el muro norte seleccionado. `sink` y `stove` ponen el punto de lavaplatos y el de gas en el muro norte. */
function setup(points: { sink?: number; stove?: number } = {}, width = 4000) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width, depth: 3000, height: 2400 });
  if (points.sink !== undefined) addFixture(w, room.id, "lavaplatos", "north", points.sink);
  if (points.stove !== undefined) addFixture(w, room.id, "estufa", "north", points.stove);
  const north: Selection = { kind: "wall", roomId: room.id, wall: "north" }, whole: Selection = { kind: "room", roomId: room.id };
  return { w, room, north, whole, say: (text: string, sel: Selection = north) => runCommand(w, sel, text) };
}
/** Lo que quedó a cierta altura, de izquierda a derecha: nombre, arranque y ancho. */
const at = (w: World, elevation: (e: number) => boolean) => w.items.filter((i) => elevation(i.elevation)).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const row = (w: World) => at(w, (e) => e < 1500);
const uppers = (w: World) => at(w, (e) => e === 1500);
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
const appliances = (w: World) => w.items.filter((i) => i.kind === "appliance").map((i) => [i.appliance!.type, i.offset, i.params.width]);
/** La frase sobre el muro norte de un cuarto nuevo: el resultado y cómo quedó el mundo. */
function order(text: string, points: { sink?: number; stove?: number } = {}) {
  const s = setup(points);
  return { ...s, r: s.say(text) };
}
/** Lo mismo que la frase debería pedirle al motor: mundo gemelo armado con las opciones dadas. */
function direct(opts: Partial<KitchenOptions>, points: { sink?: number; stove?: number } = {}) {
  const s = setup(points);
  const { plan } = buildKitchen(s.w, { roomId: s.room.id, wall: "north", ...opts });
  return { w: s.w, message: describeKitchen(plan).join(" ") };
}
const TYPICAL = { sink: 1200, stove: 2900 };
const OTHERS = "La cocina solo acomoda nevera, lavavajillas, horno y estufa de piso. Lo demás se pone aparte: clic en el muro y escribe su nombre.";
const ON_A_WALL = 'La cocina se arma sobre un muro: haz clic en el muro y escribe "cocina" o "cocina con nevera y lavavajillas".';
const FIVE = [["Bajo 1", 0, 800], ["Bajo 2", 800, 800], ["Bajo 3", 1600, 800], ["Bajo 4", 2400, 800], ["Bajo 5", 3200, 800]];
const BRIDGE_NOTE = 'Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre la nevera. Mide la tuya antes de cortar: si es más alta, deshaz y pide la cocina con "nevera de 185 cm de alto" o "sin puente".';

describe("la orden cocina con electrodomésticos", () => {
  it("\"estufa\" y \"lavaplatos\" solos no son aparatos: la cocina sale como hoy", () => {
    const { w, room, r } = order("cocina con estufa y lavaplatos a 20 cm de la izquierda");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Bajo 1", 200, 760], ["Bajo 2", 960, 760], ["Bajo 3", 1720, 760], ["Bajo 4", 2480, 760], ["Bajo 5", 3240, 760]]);
    expect(uppers(w)).toHaveLength(5);
    expect(appliances(w)).toEqual([]);
    expect(room.points).toBeUndefined();
    // Letra por letra lo que da el motor sin aparatos pedidos.
    const twin = direct({ from: 200 });
    expect(r.message).toBe(twin.message);
    expect(w.items).toEqual(twin.w.items);
  });

  it("lee el largo, la punta de la nevera y \"sin altos\" en una misma frase", () => {
    const { w, r } = order("cocina de 2,4 m con nevera a la derecha sin altos");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Bajo 1", 0, 550], ["Bajo 2", 550, 550], ["Bajo 3", 1100, 550], ["Nevera", 1675, 700]]);
    expect(named(w, "Bajo 3").params.doors).toBe(1);
    expect(uppers(w)).toEqual([]);
    expect(r.message.startsWith("Cocina de 2400 mm en el muro norte, desde 0 mm de la izquierda: 3 bajo(s) con mesón corrido y 1 electrodoméstico(s). De izquierda a derecha: Bajo 1 550 · Bajo 2 550 · Bajo 3 550 · Nevera 700.")).toBe(true);
    // Queda seleccionado el primer mueble, no la nevera.
    expect(r.select).toEqual({ kind: "item", itemId: "bajo-1" });
  });

  it("\"nevera a 20 cm de la izquierda\" arranca la cocina ahí y deja la nevera en esa punta", () => {
    const { w, r } = order("cocina con nevera a 20 cm de la izquierda");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toMatch(/^Cocina de 3800 mm en el muro norte, desde 200 mm de la izquierda: /);
    expect(row(w)).toEqual([["Nevera", 225, 700], ["Bajo 1", 950, 600], ["Bajo 2", 1550, 612], ["Bajo 3", 2162, 612], ["Bajo 4", 2774, 612], ["Bajo 5", 3386, 614]]);
    expect(named(w, "Bajo 1").params).toMatchObject({ doors: 1, hingeSide: "right", countertop: { span: 3050 } });
    // El arranque también se puede decir pegado a "cocina": ahí el número no es el largo.
    const lead = order("cocina a 20 cm de la izquierda con nevera");
    expect(lead.r.message).toMatch(/^Cocina de 3800 mm en el muro norte, desde 200 mm de la izquierda: /);
    expect(row(lead.w)[0]).toEqual(["Nevera", 225, 700]);
    const bare = order("cocina a 20 cm de la izquierda");
    expect(bare.r.message).toBe(direct({ from: 200 }).message);
    expect(order("cocina a 20 cm de la izquierda con nevera a la derecha").r.message).toMatch(/^Cocina de 3800 mm en el muro norte, desde 200 mm de la izquierda: .* Nevera 700\./);
    // Con largo y arranque, cada número va a lo suyo, como hoy.
    expect(order("cocina de 3 m a 20 cm de la izquierda").r.message).toBe(direct({ from: 200, length: 3000 }).message);
    expect(order("cocina 3 m").r.message).toBe(direct({ length: 3000 }).message);
    expect(order("cocina de 2 m desde la izquierda").r.message).toBe(direct({ from: 0, length: 2000 }).message);
    expect(order("cocina de 2 desde la izquierda sin altos").r.message).toBe(direct({ from: 0, length: 2000, uppers: false }).message);
    expect(order("cocina integral de 2,4 m.").r.message).toBe(direct({ length: 2400 }).message);
    // También con "en", si trae unidad: "en 2 muros" no es un largo.
    expect(order("cocina en 3 metros").r.message).toBe(direct({ length: 3000 }).message);
    expect(order("hazme una cocina en 3 m").r.message).toBe(direct({ length: 3000 }).message);
    expect(order("cocina en 2,4 m sin altos").r.message).toBe(direct({ length: 2400, uppers: false }).message);
    for (const text of ["cocina en 2 muros", "cocina en 60 cm de fondo", "cocina en la cocina"]) expect(order(text).r.message, text).toBe(direct({}).message);
    // Una distancia a la derecha o un fondo no son el largo.
    expect(order("cocina a 1 m de la derecha").r.message).toBe(direct({}).message);
    expect(order("cocina de 60 cm de fondo").r.message).toBe(direct({}).message);
  });

  it("la punta de la nevera sin número no ancla la cocina", () => {
    // Puerta en el muro norte de 0 a 900: la cocina arranca después. "pegada a la izquierda" es de la nevera, no de la cocina.
    for (const text of ["cocina con la nevera pegada a la izquierda", "cocina con nevera contra la pared izquierda", "cocina con nevera en el extremo izquierdo", "cocina con nevera del lado izquierdo", "cocina con nevera a mano izquierda", "cocina con nevera no frost de 300 litros pegada a la izquierda", "cocina con nevera blanca en la esquina izquierda"]) {
      const { w, say } = setup();
      runCommand(w, { kind: "wall", roomId: "cocina", wall: "north" }, "puerta de 90 x 205 pegada a la izquierda");
      const r = say(text);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(r.message, text).toMatch(/^Cocina de 3100 mm en el muro norte, desde 900 mm de la izquierda: /);
      expect(row(w)[0], text).toEqual(["Nevera", 925, 700]);
    }
    // Lo mismo con el sitio de cualquier otro aparato. Dicho de la cocina, antes de los aparatos, sí la ancla: con la puerta ahí no cabe, como hoy.
    for (const [text, starts] of [["cocina con horno en la esquina izquierda", true], ["cocina con lavadora pegada a la izquierda", true], ["cocina pegada a la izquierda con nevera a la derecha", false], ["cocina pegada a la izquierda", false]] as const) {
      const { w, say } = setup();
      runCommand(w, { kind: "wall", roomId: "cocina", wall: "north" }, "puerta de 90 x 205 pegada a la izquierda");
      const r = say(text);
      if (starts) expect(r.message, text).toMatch(/^Cocina de 3100 mm en el muro norte, desde 900 mm de la izquierda: /);
      else expect(r.message, text).toBe("En el muro norte de Cocina no hay un tramo libre de al menos 300 mm a partir de 0 mm. Mueve lo que estorba o escoge otro muro.");
    }
    for (const text of ["cocina con nevera a la derecha", "cocina con nevera pegada al muro derecho", "cocina con nevera de 2 puertas a la derecha", "cocina con nevera de 300 litros en la esquina derecha"]) {
      const { w, r } = order(text);
      expect(row(w).at(-1), `${text}: ${r.message}`).toEqual(["Nevera", 3275, 700]);
    }
    // Con ancho y punta: las dos cosas. La punta de otro aparato no se le pasa a la nevera.
    expect(row(order("cocina con nevera de 90 cm a la derecha y horno").w).at(-1)).toEqual(["Nevera", 3075, 900]);
    expect(row(order("cocina con nevera de 90 cm pegada a la derecha").w).at(-1)).toEqual(["Nevera", 3075, 900]);
    expect(row(order("cocina con nevera y horno a la derecha").w)[0]).toEqual(["Nevera", 25, 700]);
    // Entre el nombre y la punta caben el ancho y "de ancho".
    expect(row(order("cocina con nevera de 90 cm de ancho a la derecha").w).at(-1)).toEqual(["Nevera", 3075, 900]);
    expect(row(order("cocina con nevera de 70 cm de ancho pegada a la derecha").w).at(-1)).toEqual(["Nevera", 3275, 700]);
    expect(row(order("cocina de 3 m con nevera de 80 cm de ancho en el lado derecho sin altos").w).at(-1)).toEqual(["Nevera", 2175, 800]);
    // La punta que se niega, o el lado hacia donde abre la puerta, no son la punta pedida.
    for (const text of ["cocina con nevera que no quede a la derecha", "cocina con nevera lejos de la esquina derecha", "cocina con nevera que abra a la derecha"]) expect(row(order(text).w)[0], text).toEqual(["Nevera", 25, 700]);
    // Con punta y arranque en la misma frase, cada cosa a lo suyo: la punta es la que va junto al nombre.
    const both = order("cocina con nevera a la derecha a 50 cm de la izquierda");
    expect(both.r.message).toMatch(/^Cocina de 3500 mm en el muro norte, desde 500 mm de la izquierda: /);
    expect(row(both.w).at(-1)).toEqual(["Nevera", 3275, 700]);
  });

  it("un ancho fuera de rango detiene la orden antes de colocar nada", () => {
    const { w, r } = order("cocina con nevera de 2,4 m");
    expect([r.ok, r.understood, r.message]).toEqual([false, true, "Nevera: el ancho va de 500 a 1000 mm; pediste 2400."]);
    expect(w.items).toEqual([]);
    expect(order("cocina con lavavajillas de 80 cm", TYPICAL).r.message).toBe("Lavavajillas: el ancho va de 450 a 600 mm; pediste 800.");
  });

  it("solo es ancho el número que mide el aparato: puertas, puestos, litros y altos no", () => {
    for (const text of ["cocina con nevera de 2 puertas", "cocina con nevera de 300 litros", "cocina con nevera de 500 litros", "cocina con nevera de 1,80 de alto", "cocina con nevera de 1,80 m de alto", "cocina con nevera de 18 pies"]) {
      const { w, r } = order(text);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(row(w)[0], text).toEqual(["Nevera", 25, 700]);
    }
    expect(appliances(order("cocina con lavavajillas de 12 puestos", TYPICAL).w)).toEqual([["dishwasher", 1600, 600]]);
    expect(appliances(order("cocina con estufa de piso de 4 puestos", TYPICAL).w)).toEqual([["range", 2600, 600]]);
    // Los anchos de verdad se siguen leyendo.
    expect(row(order("cocina con nevera de 90 cm").w)[0]).toEqual(["Nevera", 25, 900]);
    expect(row(order("cocina con nevecón de 91").w)[0]).toEqual(["Nevera", 25, 910]);
    expect(row(order("cocina con nevera de 70 x 180 x 70").w)[0]).toEqual(["Nevera", 25, 700]);
    expect(row(order("cocina con nevera de 70 x 70").w)[0]).toEqual(["Nevera", 25, 700]);
    expect(row(order("cocina con nevera de 2 puertas de 90 cm").w)[0]).toEqual(["Nevera", 25, 900]);
    expect(row(order("cocina con nevera de 90.").w)[0]).toEqual(["Nevera", 25, 900]);
    expect(appliances(order("cocina con estufa de piso de 76 cm", TYPICAL).w)).toEqual([["range", 2520, 760]]);
    expect(appliances(order("cocina con nevecón de 91 y lavavajillas de 45", TYPICAL).w)).toEqual([["dishwasher", 350, 450]]);
  });

  it("lee el ancho aunque haya una palabra en medio, y lo que describe al aparato no tumba la orden", () => {
    for (const text of ["cocina con nevera grande de 90 cm", "cocina con nevera de dos puertas de 90 cm", "cocina con nevera de al menos 90 cm", "cocina con nevera blanca nueva de 900 mm"]) expect(row(order(text).w)[0], text).toEqual(["Nevera", 25, 900]);
    expect(appliances(order("cocina con lavavajillas angosto de 45 cm", TYPICAL).w)).toEqual([["dishwasher", 350, 450]]);
    expect(appliances(order("cocina con estufa de piso a gas de 76 cm", TYPICAL).w)).toEqual([["range", 2520, 760]]);
    // Fuegos, niveles, cajones y "de alta" describen al aparato: no son su ancho.
    for (const text of ["cocina con nevera de 2 m de alta", "cocina con nevera de dos puertas", "cocina con nevera de 2 cajones", "cocina con nevera de 2 cuerpos"]) {
      const { w, r } = order(text);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(row(w)[0], text).toEqual(["Nevera", 25, 700]);
    }
    for (const text of ["cocina con estufa de piso de 4 fuegos", "cocina con estufa de piso de cuatro boquillas", "cocina con estufa de piso de 5 parrillas"]) expect(appliances(order(text, TYPICAL).w), text).toEqual([["range", 2600, 600]]);
    for (const text of ["cocina con lavavajillas de 2 niveles", "cocina con lavavajillas de 3 bandejas", "cocina con lavavajillas de dos canastas"]) expect(appliances(order(text, TYPICAL).w), text).toEqual([["dishwasher", 1600, 600]]);
    // Con una palabra en medio solo vale un número con unidad: los años de la nevera no son su ancho.
    expect(row(order("cocina con nevera vieja de 5 años").w)[0]).toEqual(["Nevera", 25, 700]);
    // Y un ancho de verdad fuera de rango sigue deteniendo la orden.
    expect(order("cocina con nevera grande de 2 m").r.message).toBe('Nevera: el ancho va de 500 a 1000 mm; pediste 2000. ¿Es el alto? Di "nevera de 200 cm de alto".');
    // Un ancho que no puede ser alto se queda con el mensaje de siempre.
    expect(order("cocina con nevera de 1,2 m").r.message).toBe("Nevera: el ancho va de 500 a 1000 mm; pediste 1200.");
  });

  it("\"sin muebles altos\" y sus parientes son una cocina sin altos, no un mueble suelto", () => {
    for (const text of ["cocina sin altos", "cocina sin los altos", "cocina sin muebles altos", "cocina sin gabinetes altos", "cocina sin alacenas altas", "cocina sin alacenas", "cocina sin alacena", "cocina sin gabinetes superiores", "cocina sin muebles de arriba", "cocina solo bajos", "cocina solo con muebles bajos"]) {
      const { w, r } = order(text);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(row(w), text).toEqual(FIVE);
      expect(uppers(w), text).toEqual([]);
    }
    // Y nombrar las partes de la cocina no la cambia por un mueble.
    for (const text of ["cocina con muebles altos y bajos", "cocina con gabinetes", "cocina con alacenas", "cocina por módulos", "cocina con cajonera de cocina"]) {
      const { w, r } = order(text);
      expect(r.message, text).toBe(direct({}).message);
      expect(w.items, text).toHaveLength(10);
    }
    expect(order("cocina sin nevera ni altos, con horno", TYPICAL).r.message).toBe(direct({ uppers: false, appliances: [{ type: "oven" }] }, TYPICAL).message);
  });

  it("\"en la cocina\" nombra el cuarto: una nevera es una nevera y una toma, una toma", () => {
    const fridge = order("nevera en la cocina");
    expect(fridge.w.items).toHaveLength(1);
    expect(fridge.w.items[0]).toMatchObject({ kind: "appliance", appliance: { type: "fridge" }, offset: 1650, params: { width: 700 } });
    const outlet = order("toma en la cocina");
    expect(outlet.w.items).toEqual([]);
    expect(outlet.room.points).toHaveLength(1);
    expect(outlet.room.points![0]).toMatchObject({ kind: "outlet", wall: "north", offset: 2000, height: 300 });
    const gas = order("punto de gas para la cocina a 1 m de la derecha");
    expect([gas.w.items.length, gas.room.points!.map((p) => [p.kind, p.offset])]).toEqual([0, [["gas", 3000]]]);
    expect(order("puerta de la cocina de 80 x 205").room.openings).toHaveLength(1);
    expect(order("lavadora en mi cocina").w.items.map((i) => i.appliance?.type)).toEqual(["washer"]);
    // Pero "una cocina en la cocina" sí es la orden, con sus aparatos.
    expect(row(order("pon una cocina en la cocina con nevera").w)[0]).toEqual(["Nevera", 25, 700]);
  });

  it("lo que la cocina no acomoda se dice al final, y la cocina sale igual", () => {
    // Sin punto de gas el horno ahora sí se coloca, con la estufa eléctrica encima; el microondas sigue sin entrar.
    const { w, r } = order("cocina con horno y microondas");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Bajo 1", 0, 775], ["Bajo 2", 775, 775], ["Bajo 3", 1550, 775], ["Cajonera de cocina", 2325, 775], ["Bajo horno", 3100, 600], ["Horno", 3118, 564], ["Bajo 4", 3700, 300]]);
    expect(appliances(w)).toEqual([["oven", 3118, 564]]);
    expect(r.message).toBe(`${direct({ appliances: [{ type: "oven" }] }).message} ${OTHERS}`);
    // "horno microondas" es un microondas, no un horno.
    const micro = order("cocina con horno microondas", TYPICAL);
    expect(micro.r.message).toBe(`${direct({}, TYPICAL).message} ${OTHERS}`);
    const washer = order("cocina con lavadora y nevera", TYPICAL);
    expect(appliances(washer.w)).toEqual([["fridge", 25, 700]]);
    expect(washer.r.message.endsWith(OTHERS)).toBe(true);
    // La torre del horno ya entra en la cocina; la de otra cosa, no.
    expect(order("cocina con horno de torre", TYPICAL).r.message).toBe(direct({ appliances: [{ type: "oven", tower: true }] }, TYPICAL).message);
    expect(order("cocina con torre de microondas", TYPICAL).r.message).toBe(`${direct({}, TYPICAL).message} ${OTHERS}`);
    // Negarlos o no nombrarlos no agrega la frase.
    for (const text of ["cocina sin lavadora", "cocina con nevera", "cocina con horno"]) expect(order(text, TYPICAL).r.message, text).not.toContain("La cocina solo acomoda");
  });

  it("acomoda el lavavajillas del ancho pedido junto al lavaplatos", () => {
    const { w, r } = order("cocina sin altos con lavavajillas de 45 cm", TYPICAL);
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Bajo 1", 0, 350], ["Lavavajillas", 350, 450], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo 3", 3200, 800]]);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000, cutouts: [{ kind: "sink", x: 820, y: 50, width: 760, depth: 440 }, { kind: "cooktop", x: 2620, y: 50, width: 560, depth: 490 }] });
    expect(uppers(w)).toEqual([]);
  });

  it("con la habitación seleccionada pide un muro, sin comerse lo que hoy funciona", () => {
    const { w, room, whole, say } = setup();
    for (const text of ["cocina con nevera y lavavajillas", "cocina", "cocina de 3 m sin altos", "cocina con estufa de piso y alacenas"]) {
      const r = say(text, whole);
      expect([r.ok, r.understood, r.message], text).toEqual([false, true, ON_A_WALL]);
    }
    expect(w.items).toEqual([]);
    // Luces, muebles de tubo, medidas y piso del cuarto siguen su camino.
    expect(say("luces de cocina", whole).message).toBe("Luz en el techo de Cocina: a 2000 mm del muro oeste y 1500 del norte.");
    expect(say("2 luces para cocina", whole).message).toMatch(/^2 luces en el techo de Cocina/);
    expect(room.points!.map((p) => p.kind)).toEqual(["light", "light", "light"]);
    expect(say("mesa de tubo para cocina", whole).message).toMatch(/^Mesa de tubo de 1200 x 750 x 600 mm/);
    expect(say("cocina alto 2,6 m", whole).message).toBe("Cocina: altura 2600 mm.");
    expect(say("piso de cocina en cerámica 45 x 45", whole).message).toMatch(/^Cocina: piso de cerámica 450 x 450 mm/);
    expect(say("cocina de 3,6 x 3,2 m", whole).message).toBe("Cocina: 3600 x 3200 x 2600 mm.");
    // Un aparato suelto y una toma siguen pidiendo su muro con su propio mensaje.
    expect(say("nevera en la cocina", whole).message).toMatch(/^Los electrodomésticos van contra un muro/);
    expect(say("pon una nevera", whole).message).toMatch(/^Los electrodomésticos van contra un muro/);
    expect(say("toma en la cocina", whole).message).toMatch(/^Las tomas y los interruptores van en un muro/);
    expect(say("quita la cocina", whole).understood).toBe(false);
    const before = JSON.stringify(w);
    // Solo responde cuando la frase arranca pidiendo la cocina.
    for (const text of ["pon una cocina", "hazme una cocina con nevera", "quiero una cocina", "por favor, ármame la cocina con nevera", "¿puedes armar una cocina con nevera?"]) expect(say(text, whole).message, text).toBe(ON_A_WALL);
    // Si "cocina" es el nombre del cuarto, cada cosa sigue con su mensaje propio.
    expect(say("tomas de cocina", whole).message).toMatch(/^Las tomas y los interruptores van en un muro/);
    expect(say("nevera de cocina", whole).message).toMatch(/^Los electrodomésticos van contra un muro/);
    expect(say("punto de gas de cocina", whole).message).toMatch(/^Los puntos de agua, desagüe y gas van en un muro/);
    // Y lo que el intérprete no sabe hacer con el cuarto se le pasa a la IA, como antes.
    for (const text of ["agranda la cocina 50 cm", "pinta la cocina de blanco", "gira la cocina", "mueve la cocina 1 m al norte", "duplica la cocina", "cuánto cuesta la cocina", "ancho de cocina 3,5 m", "puerta para cocina"]) {
      const r = say(text, whole);
      expect([r.ok, r.understood], `${text}: ${r.message}`).toEqual([false, false]);
    }
    // "llámala" ahora renombra la habitación: aquí ya se llama así y nada cambia.
    expect(say("llámala cocina", whole).message).toBe("Cocina ya se llama así.");
    expect(JSON.stringify(w)).toBe(before);
  });

  it("escenario típico: el mensaje empieza con la fila de izquierda a derecha y queda seleccionado el primer mueble", () => {
    const two = order("cocina con nevera y lavavajillas", TYPICAL);
    expect(two.r.ok, two.r.message).toBe(true);
    // Con nevera y altos sale además su puente: cuenta entre los altos y va primero, porque la nevera quedó a la izquierda.
    expect(two.r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    expect(two.r.message).toContain(BRIDGE_NOTE);
    expect(two.r.message).toContain("Queda un remate de 125 mm a 750 mm de la izquierda");
    expect(two.r.message).toContain("Junto a un aparato que sobresale, el mueble lleva una sola puerta que abre hacia el otro lado.");
    // Después de lo que falta, la frase que enseña a pedir las tomas con la cocina.
    expect(two.r.message.endsWith('Falta por conectar: Nevera (una toma eléctrica); Lavavajillas (una toma eléctrica). Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final.')).toBe(true);
    expect(two.w.items).toHaveLength(11);
    expect(two.w.items[0].name).toBe("Bajo lavaplatos");
    expect(two.r.select).toEqual({ kind: "item", itemId: two.w.items[0].id });
    expect(two.r.message).toBe(direct({ appliances: [{ type: "fridge" }, { type: "dishwasher" }] }, TYPICAL).message);

    const three = order("cocina con nevera, lavavajillas y horno", TYPICAL);
    expect(three.r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 3 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Bajo horno 600 (con Horno). Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    expect(three.r.message).toContain("Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.");
    expect(three.w.items).toHaveLength(12);
    expect(three.r.select).toEqual({ kind: "item", itemId: "bajo-lavaplatos" });
    // "con electrodomésticos" son esos tres.
    for (const text of ["cocina con electrodomésticos", "cocina con aparatos", "cocina con espacio para los electrodomésticos"]) expect(order(text, TYPICAL).r.message, text).toBe(three.r.message);
    expect(order("cocina con todos los electrodomésticos menos el horno", TYPICAL).r.message).toBe(two.r.message);
  });

  it("estufa de piso y nevera: el mensaje dice que el mesón va en 2 tramos", () => {
    const { w, r } = order("cocina con estufa de piso y nevera", { sink: 900, stove: 2300 });
    expect(r.ok, r.message).toBe(true);
    // Los 5 altos de antes y el puente, al final de la lista porque la nevera quedó a la derecha.
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo(s) con mesón en 2 tramos, 2 electrodoméstico(s) y 6 alto(s). De izquierda a derecha: Bajo 1 500 · Bajo lavaplatos 800 · Cajonera de cocina 700 · Estufa de piso 600 · Bajo 2 325 · Bajo 3 325 · Nevera 700. Altos: Alto 1 666 · Alto 2 666 · Alto 3 668 · Alto 4 325 · Alto 5 325 · Puente nevera 750.")).toBe(true);
    expect(r.message).toContain("Nevera: a la izquierda, queda muy cerca del lavaplatos. Va a la derecha.");
    expect(r.message).toContain("El mesón va en 2 tramos: 2000 y 650 mm.");
    expect(w.items.some((i) => i.name === "Bajo estufa")).toBe(false);
    expect(r.select).toEqual({ kind: "item", itemId: "bajo-1" });
    // "estufa con horno" y "estufa de 4 puestos con horno" son la misma estufa de piso, sin horno aparte.
    for (const text of ["cocina con estufa con horno y nevera", "cocina con estufa de 4 puestos con horno y nevera", "cocina con estufa de piso con horno y nevera"]) expect(order(text, { sink: 900, stove: 2300 }).r.message, text).toBe(r.message);
    // Pedir además el horno sí lo dice.
    expect(order("cocina con estufa de piso y horno", TYPICAL).r.message).toContain("Horno: sin colocar. La estufa de piso ya trae horno.");
    expect(order("cocina con electrodomésticos y estufa de piso", TYPICAL).r.message).not.toContain("Horno:");
  });

  it("\"cocina\" a secas rodea la nevera que ya estaba y lo cuenta", () => {
    const { w, room, say } = setup({ sink: 800, stove: 3300 });
    placeCabinet(w, { roomId: room.id, wall: "north", offset: 1800, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    const r = say("cocina");
    expect(r.ok, r.message).toBe(true);
    // Los 5 altos de antes y el puente sobre la nevera que ya estaba, en su sitio entre ellos.
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo(s) con mesón en 2 tramos, 1 electrodoméstico(s) y 6 alto(s). De izquierda a derecha: Bajo 1 400 · Bajo lavaplatos 800 · Bajo 2 600 · Nevera 700 (ya estaba) · Cajonera de cocina 500 · Bajo estufa 600 · Bajo 3 400. Altos: Alto 1 600 · Alto 2 600 · Alto 3 600 · Puente nevera 700 · Alto 4 500 · Alto 5 400.")).toBe(true);
    expect(r.message).toContain("Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre Nevera.");
    expect(r.message).toContain("El mesón va en 2 tramos: 1800 y 1500 mm.");
    expect(w.items.filter((i) => i.kind === "appliance")).toHaveLength(1);
    expect(w.items).toHaveLength(13);
    expect(r.select).toEqual({ kind: "item", itemId: "bajo-1" });
    expect(checkWorld(w).filter((i) => i.code === "items-overlap" || /choca con Nevera/.test(i.message))).toEqual([]);
    // Pedirla o nombrarla de referencia no pone otra.
    const again = setup({ sink: 800, stove: 3300 });
    placeCabinet(again.w, { roomId: "cocina", wall: "north", offset: 1800, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    expect(again.say("cocina con nevera").message).toContain("Nevera: ya está en este muro. Queda en su sitio.");
    expect(again.w.items.filter((i) => i.kind === "appliance")).toHaveLength(1);
  });

  it("negar un aparato o usarlo de referencia no lo pide", () => {
    const plain = direct({}, TYPICAL).message, oven = direct({ appliances: [{ type: "oven" }] }, TYPICAL).message, fridge = direct({ appliances: [{ type: "fridge" }] }, TYPICAL).message;
    for (const text of ["cocina sin nevera", "cocina sin nevera ni horno", "cocina sin nevera y horno", "cocina sin espacio para la nevera", "cocina sin electrodomésticos", "cocina sin espacio para los electrodomésticos", "cocina, no quiero electrodomésticos", "cocina junto a la nevera", "cocina al lado del lavavajillas", "cocina frente a la nevera", "cocina hasta la lavadora"]) expect(order(text, TYPICAL).r.message, text).toBe(plain);
    for (const text of ["cocina con horno sin nevera", "cocina sin nevera, con horno", "cocina con horno, sin nevera ni lavavajillas", "cocina con horno, no quiero nevera", "cocina con horno junto a la nevera", "cocina con estufa y horno"]) expect(order(text, TYPICAL).r.message, text).toBe(oven);
    for (const text of ["cocina con nevera pero sin lavavajillas", "cocina con nevera y sin horno", "cocina con nevera pero no pongas horno", "cocina sin electrodomésticos pero con nevera", "cocina con espacio para la nevera", "cocina con al menos nevera", "cocina con nevera no frost", "cocina con refrigeradora", "Cocina con Nevera."]) expect(order(text, TYPICAL).r.message, text).toBe(fridge);
    // Otras formas corrientes de negar: con pronombre, "nada de", "sin incluir", "ni con", y el "no" después del nombre.
    for (const text of ["cocina con horno, no me pongas nevera", "cocina con horno pero nevera no", "cocina con horno sin incluir nevera", "cocina con horno, no hace falta nevera", "cocina con horno, nada de nevera", "cocina con horno pero ninguna nevera", "cocina con horno, la nevera no."]) expect(order(text, TYPICAL).r.message, text).toBe(oven);
    for (const text of ["cocina ni con nevera ni con horno", "cocina sin nada de electrodomésticos", "cocina sin incluir electrodomésticos", "cocina sin ningún tipo de electrodomésticos", "cocina libre de electrodomésticos"]) expect(order(text, TYPICAL).r.message, text).toBe(plain);
    // El "no" después del nombre también lo saca de "con electrodomésticos".
    expect(appliances(order("cocina con electrodomésticos pero nevera no", TYPICAL).w).map(([type]) => type)).toEqual(["dishwasher", "oven"]);
    // "no olvides" y "que no falte" piden el aparato, no lo niegan. Y un "no" que habla de otra cosa no niega al aparato que sigue.
    const two = direct({ appliances: [{ type: "fridge" }, { type: "dishwasher" }] }, TYPICAL).message, three = direct({ appliances: [{ type: "fridge" }, { type: "dishwasher" }, { type: "oven" }] }, TYPICAL).message;
    for (const text of ["cocina con nevera y lavavajillas, no olvides el horno", "cocina con nevera y lavavajillas, no te olvides del horno"]) expect(order(text, TYPICAL).r.message, text).toBe(three);
    expect(order("cocina con lavavajillas y que no falte la nevera", TYPICAL).r.message).toBe(two);
    for (const text of ["cocina no muy grande con nevera", "cocina con espacio libre para la nevera"]) expect(order(text, TYPICAL).r.message, text).toBe(fridge);
    // Nombrarlo de referencia tampoco lo quita si además se pide.
    expect(appliances(order("cocina con nevera y horno junto a la nevera", TYPICAL).w).map(([type]) => type)).toEqual(["fridge", "oven"]);
    expect(appliances(order("cocina con lavavajilla", TYPICAL).w)).toEqual([["dishwasher", 1600, 600]]);
    expect(appliances(order("cocina con lavaplatos eléctrico", TYPICAL).w)).toEqual([["dishwasher", 1600, 600]]);
  });

  it("lo que va en el muro no mueve el mueble ni el punto que quedó seleccionado", () => {
    // Después de la cocina queda seleccionado un mueble: una toma escrita ahí lo movería.
    const { w, room, r, say } = order("cocina con nevera y lavavajillas", TYPICAL);
    const item: Selection = r.select!;
    const before = JSON.stringify(w);
    for (const text of ["toma a 40 cm de la izquierda", "toma a 1,2 m del piso", "interruptor", "punto de gas a 1 m de la derecha", "cocina con nevera", "pon una cocina"]) {
      const res = say(text, item);
      expect([res.ok, res.understood, res.message], text).toEqual([false, true, "Eso va en el muro, no en Bajo lavaplatos: haz clic en el muro norte y escríbelo otra vez."]);
    }
    expect(JSON.stringify(w)).toBe(before);
    // Mover el mueble, medirlo o cambiarlo por un aparato sigue igual.
    expect(say("céntralo entre las tomas", item).message).toBe("Bajo lavaplatos: ahora de 1600 a 2400 mm en el muro norte.");
    expect(say("a 90 cm de la izquierda", item).message).toBe("Bajo lavaplatos: ahora de 900 a 1700 mm en el muro norte.");
    expect(say("muévelo 10 cm a la izquierda", item).message).toBe("Bajo lavaplatos: ahora de 800 a 1600 mm en el muro norte.");
    expect(say("ensancha el bajo de cocina 1 cm", item).message).toBe("Bajo lavaplatos: ancho 810 mm (antes 800).");
    expect(say("cámbialo por una nevera de cocina", { kind: "item", itemId: "bajo-1" }).message).toMatch(/^Nevera de 700 x 1750 x 700 mm donde estaba Bajo 1\./);

    // El ejemplo de la documentación, escrito seguido con un solo clic en el muro: cada punto queda seleccionado y el siguiente va al mismo muro.
    const doc = setup();
    const sink = doc.say("punto de lavaplatos a 1,2 m de la izquierda");
    const gas = doc.say("punto de gas a 1,1 m de la derecha", sink.select!);
    expect(gas.message).toMatch(/^En el muro norte: punto de gas a 2900 mm de la izquierda/);
    expect(doc.room.points!.map((p) => [p.kind, p.offset])).toEqual([["water", 1100], ["drain", 1200], ["gas", 2900]]);
    const built = doc.say("cocina con nevera y lavavajillas", gas.select!);
    expect(built.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    // Mover el punto seleccionado sigue igual, también nombrándolo.
    const gasSel: Selection = gas.select!;
    expect(doc.say("mueve el punto de gas 10 cm a la derecha", gasSel).message).toBe("Punto de gas: a 3000 mm de la izquierda y 700 mm del piso, en el muro norte.");
    expect(doc.say("a 1 m de la derecha", gasSel).message).toBe("Punto de gas: a 3000 mm de la izquierda y 700 mm del piso, en el muro norte.");
    expect(doc.say("toma de cocina a 2 m de la izquierda", gasSel).message).toBe("Punto de gas: a 2000 mm de la izquierda y 700 mm del piso, en el muro norte.");
    void room;
  });

  it("los muebles y los aparatos sueltos se piden como hoy", () => {
    const { w, room, say } = setup();
    const south: Selection = { kind: "wall", roomId: room.id, wall: "south" }, east: Selection = { kind: "wall", roomId: room.id, wall: "east" }, west: Selection = { kind: "wall", roomId: room.id, wall: "west" };
    expect(say("mueble de cocina").message).toBe("Mueble de 800 x 2000 x 500 mm en el muro norte, centrada, a 1600 mm de la izquierda.");
    expect(say("alacena de cocina de 900 x 700 x 350 a 1,5 m del piso con 2 puertas", south).message).toBe("Alacena de 900 x 700 x 350 mm en el muro sur, centrada, a 1550 mm de la izquierda, a 1500 mm del piso.");
    expect(say("cajonera de 80 x 90 x 50", east).message).toMatch(/^Cajonera de 800 x 900 x 500 mm en el muro este/);
    // "cajonera de cocina" es una cajonera, no la cocina entera.
    expect(say("cajonera de cocina de 60 x 90 x 60", west).message).toMatch(/^Cajonera de 600 x 900 x 600 mm en el muro oeste/);
    expect(w.items.map((i) => i.name)).toEqual(["Mueble", "Alacena", "Cajonera", "Cajonera"]);
    // Con medidas de mueble, "cocina con alacena de…" sigue siendo esa alacena.
    expect(order("cocina con alacena de 80 x 200 x 40").r.message).toBe("Alacena de 800 x 2000 x 400 mm en el muro norte, centrada, a 1600 mm de la izquierda.");
    // "cocina con isla" es la cocina con su isla. En este cuarto de 3 m de fondo no cabe: la cocina sale igual y la respuesta dice por qué.
    const isle = order("cocina con isla");
    expect(isle.w.items.map((i) => i.name)).toEqual(order("cocina").w.items.map((i) => i.name));
    expect(isle.r.message.endsWith("Isla: sin colocar. Desde el muro norte, la cocina, un pasillo de 900, la isla y un paso de 900 detrás piden 3076 mm. El cuarto mide 3000.")).toBe(true);
    // Con tres medidas, el mueble suelto de siempre.
    expect(order("cocina con isla de 180 x 90 x 60").w.items.map((i) => i.name)).toEqual(["Isla"]);

    const b = setup();
    expect(b.say("nevera a 10 cm de la derecha").message).toMatch(/^Nevera de 700 x 1750 x 700 mm en el muro norte, de 3200 a 3900 mm\./);
    expect(b.say("estufa de 76 x 90 x 60 a 50 cm de la izquierda").message).toMatch(/^Estufa de piso de 760 x 900 x 600 mm en el muro norte, de 500 a 1260 mm\./);
    expect(b.say("lavavajilla", { kind: "wall", roomId: "cocina", wall: "south" }).message).toMatch(/^Lavavajillas de 600 x 850 x 600 mm en el muro sur/);
    expect(b.say("punto de lavaplatos a 1,5 m de la izquierda", { kind: "wall", roomId: "cocina", wall: "east" }).message).toMatch(/^Lavaplatos en el muro este, con eje a 1500 mm de la izquierda/);
    expect(b.say("toma para la nevera a 20 cm de la derecha", { kind: "wall", roomId: "cocina", wall: "north" }).message).toMatch(/^Toma en el muro norte, a 3800 mm de la izquierda/);
    expect(b.w.items.map((i) => i.appliance?.type)).toEqual(["fridge", "range", "dishwasher"]);
    expect(b.room.points!.map((p) => p.kind)).toEqual(["water", "drain", "outlet"]);
    // Quitar no arma nada: se le pasa a la IA.
    const gone = order("quita la cocina");
    expect([gone.r.ok, gone.r.understood, gone.w.items.length]).toEqual([false, false, 0]);
    expect(order("quita la nevera de la cocina").w.items).toEqual([]);
  });
});

describe("la orden cocina con mueble puente y alto de la nevera", () => {
  const bridges = (w: World) => w.items.filter((i) => i.name === "Puente nevera").map((i) => [i.offset, i.params.width, i.elevation, i.params.height]);
  const fridge = (w: World) => w.items.find((i) => i.appliance?.type === "fridge")!;
  const ONE: KitchenOptions["appliances"] = [{ type: "fridge" }];

  it("con nevera y altos sale con puente; \"sin puente\" y sus parientes lo quitan y no cambian nada más", () => {
    const on = order("cocina con nevera", TYPICAL);
    expect(on.r.message).toBe(direct({ appliances: ONE }, TYPICAL).message);
    expect(bridges(on.w)).toEqual([[0, 750, 1800, 400]]);
    expect(on.r.message).toContain(BRIDGE_NOTE);
    const off = direct({ appliances: ONE, bridge: false }, TYPICAL);
    for (const text of ["cocina con nevera sin puente", "cocina con nevera, sin mueble puente", "cocina con nevera pero sin el puente", "cocina con nevera, no pongas puente", "cocina con nevera y sin puente sobre la nevera", "cocina con nevera, sin el mueble puente", "cocina con nevera ni puente", "cocina con nevera, el puente no", "cocina sin puente con nevera",
      // Más formas de decir que no: en plural, con "ningún", "excepto", "menos", "salvo", "olvida", "que no tenga" y "el puente no lo quiero".
      "cocina con nevera sin puentes", "cocina con nevera, ningún puente", "cocina con nevera y ningún puente", "cocina con nevera, el puente no lo quiero", "cocina con nevera, el puente no lo pongas", "cocina con nevera excepto el puente", "cocina con nevera menos el puente", "cocina con nevera salvo el puente", "cocina con nevera, olvida el puente", "cocina con nevera, que no tenga puente", "cocina con nevera y no quiero ningún puente"]) {
      const { w, r } = order(text, TYPICAL);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(r.message, text).toBe(off.message);
      expect(w.items, text).toEqual(off.w.items);
      expect(r.message, text).not.toMatch(/[Pp]uente/);
    }
    // Lo que queda es la cocina de siempre, con sus 4 altos y sin nada sobre la nevera.
    expect(off.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo(s) con mesón corrido, 1 electrodoméstico(s) y 4 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Bajo 1 462 · Cajonera de cocina 463 · Bajo estufa 600 · Bajo 2 800. Altos: Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    expect(off.w.items).toEqual(on.w.items.filter((i) => i.name !== "Puente nevera"));
    // "mueble puente" no es un mueble suelto.
    expect(order("cocina con nevera, sin mueble puente", TYPICAL).w.items.some((i) => i.name === "Mueble")).toBe(false);
  });

  it("pedir el puente es lo mismo que no decir nada", () => {
    const usual = order("cocina con nevera", TYPICAL);
    for (const text of ["cocina con nevera y puente", "cocina con nevera y mueble puente", "cocina con nevera, con puente sobre la nevera", "cocina con nevera con su puente", "cocina con nevera más el mueble puente", "cocina con nevera y puentes"]) {
      const { w, r } = order(text, TYPICAL);
      expect(r.message, text).toBe(usual.r.message);
      expect(w.items, text).toEqual(usual.w.items);
    }
    // Lo que describe al puente no se le pega a la nevera: su tamaño sale de ella y no se escoge.
    for (const text of ["cocina con nevera y puente de 40 cm", "cocina con nevera y puente de 60 cm de alto", "cocina con nevera sin puente de 80 cm"]) {
      const { w, r } = order(text, TYPICAL);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(w.items.find((i) => i.name === "Nevera")!.params, text).toEqual({ width: 700, height: 1750, depth: 700 });
    }
    // Sin nevera no hay qué puentear, se pida o no.
    const plain = direct({}, TYPICAL).message;
    for (const text of ["cocina con puente", "cocina sin puente", "cocina con mueble puente"]) expect(order(text, TYPICAL).r.message, text).toBe(plain);
  });

  it("lee el alto de la nevera cuando la acompaña, y el puente se acomoda o dice que no cabe", () => {
    const tall = direct({ appliances: [{ type: "fridge", height: 1850 }] });
    for (const text of ["cocina con nevera de 185 cm de alto", "cocina con nevera de 1,85 m de alto", "cocina con nevera de 1850 mm de alto", "cocina con nevera de 185 de alto", "cocina con nevera de 1,85 m de altura",
      // Con la palabra antes del número, entre paréntesis o tras dos puntos.
      "cocina con nevera de alto 185 cm", "cocina con nevera, alto 185 cm", "cocina con nevera (185 cm de alto)", "cocina con nevera de altura 1,85 m", "cocina con nevera: 185 cm de alto", "cocina con nevera alta de 185 cm"]) {
      const { w, r } = order(text);
      expect(r.message, text).toBe(tall.message);
      expect(fridge(w).params, text).toEqual({ width: 700, height: 1850, depth: 700 });
      expect(bridges(w), text).toEqual([[0, 750, 1900, 300]]);
    }
    expect(tall.message).toContain("Puente nevera: queda a 1900 mm del piso, con 50 mm de aire sobre la nevera de 1850 mm. Mide la tuya antes de cortar.");
    // Con ancho y alto: 80 cm de ancho y 190 de alto. Con 190 ya no caben los 300 mm del puente, y lo dice.
    const big = order("cocina con nevera de 80 cm y 190 cm de alto");
    expect(big.r.message).toBe(direct({ appliances: [{ type: "fridge", width: 800, height: 1900 }] }).message);
    expect(fridge(big.w).params).toEqual({ width: 800, height: 1900, depth: 700 });
    expect(bridges(big.w)).toEqual([]);
    expect(big.r.message).toContain("Puente nevera: sin poner. La nevera llega a 1900 mm del piso y encima no quedan los 300 mm que pide el mueble.");
    const lower = order("cocina con nevera de 180 cm de altura");
    expect(fridge(lower.w).params.height).toBe(1800);
    expect(bridges(lower.w)).toEqual([[0, 750, 1850, 350]]);
    // Las frases que ya traían el alto siguen sin leerlo como ancho, y ahora la nevera sale de ese alto.
    expect(fridge(order("cocina con nevera de 1,80 de alto").w).params).toEqual({ width: 700, height: 1800, depth: 700 });
    expect(fridge(order("cocina con nevera de 2 m de alta").w).params).toEqual({ width: 700, height: 2000, depth: 700 });
    expect(fridge(order("cocina con nevera de 2 puertas de 90 cm, de 170 cm de alto").w).params).toEqual({ width: 900, height: 1700, depth: 700 });
    // El alto de otro aparato, o un número que no es alto, no es el de la nevera.
    // En "nevera de A x B", B es el alto cuando cae entre 1400 y 2100: el segundo número de unas medidas es el alto, como al poner un aparato suelto.
    expect(fridge(order("cocina con nevera de 80 x 185").w).params).toEqual({ width: 800, height: 1850, depth: 700 });
    expect(fridge(order("cocina con nevera de 70 x 180 x 70").w).params).toEqual({ width: 700, height: 1800, depth: 700 });
    for (const text of ["cocina con nevera y lavavajillas de 82 cm de alto", "cocina con nevera y horno de 60 cm de alto", "cocina con nevera y altos de 70 cm de alto", "cocina con nevera de 70 x 70", "cocina con nevera alta", "cocina con nevera y puente de 40 cm de alto", "cocina con nevera alta de 80 cm", "cocina con nevera de alto 90 cm"]) {
      const { w, r } = order(text, TYPICAL);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(fridge(w).params.height, text).toBe(1750);
    }
    // Fuera de rango, el error del motor, sin colocar nada.
    const bad = order("cocina con nevera de 250 cm de alto");
    expect([bad.r.ok, bad.r.understood, bad.r.message]).toEqual([false, true, "Nevera: el alto va de 1400 a 2100 mm; pediste 2500."]);
    expect(bad.w.items).toEqual([]);
    expect(order("cocina con nevera de 1,2 m de alto").r.message).toBe("Nevera: el alto va de 1400 a 2100 mm; pediste 1200.");
  });

  it("las palabras del puente y del alto no cambian lo demás de la orden: aparatos, anchos, punta, arranque, largo, altos y tomas", () => {
    const orders: [string, { sink?: number; stove?: number }][] = [
      ["cocina con nevera, lavavajillas y horno", TYPICAL],
      ["cocina de 3 m con nevera a la derecha", {}],
      ["cocina con nevera de 90 cm pegada a la derecha y lavavajillas de 45 cm", { sink: 1200 }],
      ["cocina con nevera a 20 cm de la izquierda", {}],
      ["cocina con nevera y tomas", TYPICAL],
      ["cocina de 2,4 m con nevera sin altos", TYPICAL],
      ["cocina con estufa de piso y nevera", { sink: 900, stove: 2300 }],
      ["pon una cocina con nevera de 80 cm, lavavajillas de 45 cm y tomas", TYPICAL],
    ];
    const seen: number[][][] = [];
    for (const [text, points] of orders) {
      const usual = order(text, points);
      expect(usual.r.ok, `${text}: ${usual.r.message}`).toBe(true);
      expect(fridge(usual.w), text).toBeDefined();
      seen.push(bridges(usual.w));
      const rest = (w: World) => w.items.filter((i) => i.name !== "Puente nevera");
      // Negado: lo mismo sin el puente.
      for (const neg of [" sin puente", ", sin mueble puente", " pero sin el puente", ", no pongas puente"]) {
        const off = order(text + neg, points);
        expect(off.r.ok, `${text}${neg}: ${off.r.message}`).toBe(true);
        expect(off.w.items, text + neg).toEqual(rest(usual.w));
        expect(off.room.points, text + neg).toEqual(usual.room.points);
        expect(off.r.message, text + neg).not.toMatch(/[Pp]uente/);
      }
      // Pedido: lo mismo.
      for (const pos of [" y puente", " y mueble puente"]) {
        const same = order(text + pos, points);
        expect(same.r.message, text + pos).toBe(usual.r.message);
        expect(same.w.items, text + pos).toEqual(usual.w.items);
      }
      // Con alto: la misma cocina, con la nevera de ese alto y el puente acomodado a ella.
      const tall = order(text.replace("nevera", "nevera de 185 cm de alto"), points);
      expect(tall.r.ok, `${text} con alto: ${tall.r.message}`).toBe(true);
      const flat = (w: World) => rest(w).map((i) => (i.appliance?.type === "fridge" ? { ...i, params: { ...i.params, height: 0 } } : i));
      expect(flat(tall.w), `${text} con alto`).toEqual(flat(usual.w));
      expect(fridge(tall.w).params.height, `${text} con alto`).toBe(1850);
      expect(tall.room.points, `${text} con alto`).toEqual(usual.room.points);
      expect(bridges(tall.w), `${text} con alto`).toEqual(bridges(usual.w).map(([at, width]) => [at, width, 1900, 300]));
    }
    // El puente no tiene punta propia: una punta dicha justo después de él es la de la nevera.
    const right = order("cocina con nevera a la derecha", {});
    for (const text of ["cocina con nevera sin puente a la derecha", "cocina con nevera y sin puente a la derecha", "cocina con nevera, sin mueble puente a la derecha"]) {
      const off = order(text, {});
      expect(off.w.items, text).toEqual(right.w.items.filter((i) => i.name !== "Puente nevera"));
    }
    expect(order("cocina con nevera y puente a la derecha", {}).w.items).toEqual(right.w.items);
    expect(order("cocina con nevera sin puente a 50 cm de la derecha", {}).w.items).toEqual(order("cocina con nevera a 50 cm de la derecha sin puente", {}).w.items);
    // El puente siguió a la nevera en cada una: a la izquierda, a la derecha, a 20 cm del muro y con otros anchos. Sin altos no hay.
    expect(seen).toEqual([[[0, 750, 1800, 400]], [[2250, 750, 1800, 400]], [[3050, 950, 1800, 400]], [[200, 750, 1800, 400]], [[0, 750, 1800, 400]], [], [[3250, 750, 1800, 400]], [[0, 850, 1800, 400]]]);
    // "sin altos" quita también el puente, y no hace falta decirlo.
    const low = order("cocina de 2,4 m con nevera sin altos", TYPICAL);
    expect([bridges(low.w), low.w.items.some((i) => i.elevation > 0)]).toEqual([[], false]);
    expect(low.r.message).not.toMatch(/[Pp]uente/);
  });

  it("\"puente\" fuera de una orden de cocina no significa nada nuevo, y con otra selección la orden pide un muro", () => {
    // Un mueble suelto que se llama así sigue siendo un mueble, y "puente" a secas no se entiende.
    const { w, room, say, whole } = setup(TYPICAL);
    expect(say("mueble puente de 80 x 40 x 35 a 1,8 m del piso", { kind: "wall", roomId: room.id, wall: "south" }).message).toBe("Mueble de 800 x 400 x 350 mm en el muro sur, centrada, a 1600 mm de la izquierda, a 1800 mm del piso.");
    expect([say("puente").ok, say("puente").understood]).toEqual([false, false]);
    expect([say("sin puente").ok, say("sin puente").understood]).toEqual([false, false]);
    expect(w.items.map((i) => i.name)).toEqual(["Mueble"]);
    // Con la habitación o un mueble seleccionados, la orden con puente pide un muro, como cualquier orden de cocina.
    const before = JSON.stringify(w);
    for (const text of ["cocina con nevera, sin mueble puente", "cocina con nevera y mueble puente", "cocina con nevera de 185 cm de alto sin puente"]) {
      expect(say(text, whole).message, text).toBe(ON_A_WALL);
      expect(say(text, { kind: "item", itemId: w.items[0].id }).message, text).toBe("Eso va en el muro, no en Mueble: haz clic en el muro sur y escríbelo otra vez.");
    }
    expect(JSON.stringify(w)).toBe(before);
    // Con un punto del muro seleccionado va a ese muro, como siempre.
    const built = say("cocina con nevera, sin mueble puente", { kind: "point", roomId: room.id, pointId: room.points![0].id });
    expect(built.ok, built.message).toBe(true);
    expect(built.message).toBe(direct({ appliances: ONE, bridge: false }, TYPICAL).message);
  });
});

describe("la orden cocina con horno sin punto de gas y con estufa eléctrica", () => {
  const OVEN: KitchenOptions["appliances"] = [{ type: "oven" }];
  const COOK_NOTE = 'Bajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez.';
  const COOK_HINT = 'Para marcar la zona de cocción de la estufa eléctrica, deshaz y pide la cocina otra vez con "y horno" justo después de la estufa: la estufa va sobre el mueble del horno.';
  const OUTLET_HINT = 'Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final.';
  const SINK = { sink: 1200 };

  it("\"cocina con horno\" sin punto de gas ya lo coloca, y con punto de gas responde como siempre", () => {
    const { w, r } = order("cocina con horno", SINK);
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Cajonera de cocina", 1600, 600], ["Bajo horno", 2200, 600], ["Horno", 2218, 564], ["Bajo 2", 2800, 600], ["Bajo 3", 3400, 600]]);
    expect(appliances(w)).toEqual([["oven", 2218, 564]]);
    // Sobre el mueble del horno no hay alto: ahí va la campana.
    expect(uppers(w)).toEqual([["Alto 1", 0, 733], ["Alto 2", 733, 733], ["Alto 3", 1466, 734], ["Alto 4", 2800, 600], ["Alto 5", 3400, 600]]);
    expect(r.message).toBe(direct({ appliances: OVEN }, SINK).message);
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo(s) con mesón corrido, 1 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Bajo 1 800 · Bajo lavaplatos 800 · Cajonera de cocina 600 · Bajo horno 600 (con Horno) · Bajo 2 600 · Bajo 3 600.")).toBe(true);
    expect(r.message).toContain(`Sobre la estufa dejé libre para la campana. ${COOK_NOTE} Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.`);
    expect(r.message).not.toContain("Horno: sin colocar");
    // Queda seleccionado el primer mueble, como siempre.
    expect(r.select).toEqual({ kind: "item", itemId: "bajo-1" });
    // "con electrodomésticos" trae el horno: el escenario de referencia sin punto de gas.
    const all = order("cocina con electrodomésticos", SINK);
    expect(all.r.message).toBe(order("cocina con nevera, lavavajillas y horno", SINK).r.message);
    expect(row(all.w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Bajo horno", 2275, 600], ["Horno", 2293, 564], ["Cajonera de cocina", 2875, 562], ["Bajo 1", 3437, 563]]);
    // Con punto de gas en la fila la respuesta es la de antes: el horno junto al módulo de la estufa y sin la nota de la estufa eléctrica.
    const gas = order("cocina con horno", TYPICAL);
    expect(gas.r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo(s) con mesón corrido, 1 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Bajo 1 800 · Bajo lavaplatos 800 · Bajo 2 500 · Cajonera de cocina 500 · Bajo estufa 600 · Bajo horno 600 (con Horno). Altos: Alto 1 650 · Alto 2 650 · Alto 3 650 · Alto 4 650 · Alto 5 800.")).toBe(true);
    expect(gas.r.message).not.toMatch(/eléctrica o de inducción/);
    // Si no cabe, la cocina sale sin él y el motivo trae los números.
    const short = setup(SINK, 2400);
    const none = short.say("cocina con nevera y horno");
    expect(none.message).toContain("Horno: sin colocar. Pide 600 mm, a 300 o más del lavaplatos y de la nevera. Hay 125 mm libres a la izquierda del lavaplatos y 725 a la derecha.");
    expect(row(short.w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Bajo 1", 1675, 725]]);
  });

  it("nombrar la estufa eléctrica junto al horno da lo mismo que pedir solo el horno", () => {
    for (const points of [{}, SINK, TYPICAL]) {
      const usual = order("cocina con horno", points);
      for (const text of ["cocina con horno y estufa eléctrica", "cocina con horno y estufa de inducción", "cocina con horno eléctrico", "cocina con horno y vitrocerámica", "cocina con horno y placa de inducción", "cocina con estufa eléctrica y horno", "cocina con horno y estufa vitrocerámica", "Cocina con horno y estufa de inducción."]) {
        const { w, room, r } = order(text, points);
        expect(r.message, text).toBe(usual.r.message);
        expect(w.items, text).toEqual(usual.w.items);
        expect(room.points, text).toEqual(usual.room.points);
        expect(r.select, text).toEqual(usual.r.select);
      }
    }
    // Y no cambia lo demás que se lee de la orden: aparatos, anchos, punta, arranque, largo, altos, puente y tomas.
    const twins: [string, string, { sink?: number; stove?: number }][] = [
      ["cocina con nevera, lavavajillas, horno y estufa de inducción", "cocina con nevera, lavavajillas y horno", SINK],
      ["cocina con nevera, lavavajillas, horno y estufa de inducción", "cocina con nevera, lavavajillas y horno", TYPICAL],
      ["cocina de 3 m con horno y estufa eléctrica sin altos", "cocina de 3 m con horno sin altos", {}],
      ["cocina con nevera a la derecha, horno eléctrico y tomas", "cocina con nevera a la derecha, horno y tomas", SINK],
      ["cocina con horno y vitrocerámica a 20 cm de la izquierda", "cocina con horno a 20 cm de la izquierda", {}],
      ["cocina con nevera de 80 cm, horno y estufa de inducción de 60 cm", "cocina con nevera de 80 cm y horno", {}],
      ["cocina con nevera de 185 cm de alto, horno y estufa eléctrica, sin puente", "cocina con nevera de 185 cm de alto y horno, sin puente", SINK],
      ["pon una cocina con lavavajillas de 45 cm, horno eléctrico y nevera pegada a la derecha", "pon una cocina con lavavajillas de 45 cm, horno y nevera pegada a la derecha", { sink: 2000 }],
    ];
    for (const [text, twin, points] of twins) {
      const a = order(text, points), b = order(twin, points);
      expect(a.r.ok, `${text}: ${a.r.message}`).toBe(true);
      expect(a.r.message, text).toBe(b.r.message);
      expect(a.w.items, text).toEqual(b.w.items);
      expect(a.room.points, text).toEqual(b.room.points);
    }
  });

  it("la estufa eléctrica sin horno no cambia la cocina, y la respuesta dice cómo marcar la zona de cocción", () => {
    const plain = order("cocina");
    for (const text of ["cocina con estufa de inducción", "cocina con estufa eléctrica", "cocina con vitrocerámica", "cocina con placa de inducción", "cocina con estufa vitrocerámica", "cocina con placa eléctrica", "cocina con fogón eléctrico", "cocina con anafe eléctrico", "cocina con cubierta eléctrica"]) {
      const { w, r } = order(text);
      expect(r.ok, `${text}: ${r.message}`).toBe(true);
      expect(w.items, text).toEqual(plain.w.items);
      expect(r.message, text).toBe(`${plain.r.message} ${COOK_HINT}`);
    }
    // Con otros aparatos, lo mismo: la cocina de siempre y la frase al final.
    const fridge = order("cocina con nevera y estufa de inducción", SINK);
    expect(fridge.r.message).toBe(`${direct({ appliances: [{ type: "fridge" }] }, SINK).message} ${COOK_HINT}`);
    // Lo que dice la frase funciona: con "y horno" justo después de la estufa sale el mueble del horno y ya no hace falta. También si la orden sigue con una negación de aparatos.
    const fixed = order("cocina con nevera y estufa de inducción y horno", SINK);
    expect(fixed.r.message).toBe(order("cocina con nevera y horno", SINK).r.message);
    expect(fixed.r.message).not.toContain(COOK_HINT);
    for (const [text, stove] of [["cocina con estufa de inducción sin nevera", "estufa de inducción"], ["cocina con estufa de inducción sin lavavajillas", "estufa de inducción"], ["cocina con vitrocerámica sin nevera ni lavavajillas", "vitrocerámica"], ["cocina de 3 m con placa eléctrica, sin altos", "placa eléctrica"]]) {
      const asked = order(text, SINK);
      expect(asked.r.message, text).toContain(COOK_HINT);
      const follow = order(text.replace(stove, `${stove} y horno`), SINK);
      expect(follow.w.items.some((i) => i.name === "Bajo horno"), text).toBe(true);
      expect(follow.r.message, text).not.toContain(COOK_HINT);
    }
    // Con punto de gas la cocina ya trae su módulo de estufa: no se agrega nada.
    expect(order("cocina con estufa de inducción", TYPICAL).r.message).toBe(direct({}, TYPICAL).message);
    // Con punto de gas en la fila y sin módulo de estufa (el gas cae sobre el lavaplatos), pedir el horno no lo pondría: la frase no sale.
    const over = order("cocina con estufa de inducción", { sink: 1200, stove: 1300 });
    expect(over.r.message).toBe(direct({}, { sink: 1200, stove: 1300 }).message);
    expect(order("cocina con estufa de inducción y horno", { sink: 1200, stove: 1300 }).r.message).toContain("Horno: sin colocar. Va junto al módulo de la estufa y aquí no salió.");
    // Tampoco si el horno no cabría: en 2,4 m con nevera no hay sitio.
    const tiny = setup(SINK, 2400);
    expect(tiny.say("cocina con nevera y estufa de inducción").message).not.toContain(COOK_HINT);
    // Ni con una estufa de piso pedida: su propio motivo ya lo dice.
    expect(order("cocina con estufa de piso y vitrocerámica").r.message).not.toContain(COOK_HINT);
    // Negada no pide nada, ni sola ni al final de una lista.
    for (const text of ["cocina sin estufa eléctrica", "cocina sin horno ni estufa de inducción", "cocina, nada de vitrocerámica", "cocina sin nevera y estufa eléctrica"]) expect(order(text).r.message, text).toBe(plain.r.message);
    // "estufa" a secas sigue como estaba, y la estufa de piso tiene su propio motivo.
    expect(order("cocina con estufa").r.message).toBe(plain.r.message);
    expect(order("cocina con estufa de piso eléctrica").r.message).not.toContain(COOK_HINT);
    // Si el horno se pidió y no cupo, su motivo ya lo explica.
    const short = setup(SINK, 2400);
    const none = short.say("cocina con nevera, horno y estufa de inducción");
    expect(none.message).toContain("Horno: sin colocar. Pide 600 mm");
    expect(none.message).not.toContain(COOK_HINT);
    // Con la frase de las tomas, cada una a lo suyo. Con una cantidad de tomas, primero va la de la cantidad.
    expect(order("cocina con estufa de inducción y su toma").r.message).toBe(`${plain.r.message} ${COOK_HINT} ${OUTLET_HINT}`);
    const counted = order("cocina con estufa de inducción y 3 tomas");
    expect(counted.r.message.endsWith(`La cantidad no se escoge: va una toma por aparato nuevo y una cada 1,2 m de mesón. ${COOK_HINT}`)).toBe(true);
  });

  it("con otra selección la orden pide un muro, y fuera de una orden de cocina nada cambia", () => {
    const { w, room, say, whole } = setup();
    say("mueble de 80 x 90 x 50", { kind: "wall", roomId: room.id, wall: "south" });
    const item: Selection = { kind: "item", itemId: w.items[0].id };
    const before = JSON.stringify(w);
    for (const text of ["cocina con horno y estufa eléctrica", "cocina con horno y estufa de inducción", "cocina con horno eléctrico", "cocina con horno y vitrocerámica", "cocina con estufa de inducción"]) {
      expect(say(text, whole).message, text).toBe(ON_A_WALL);
      expect(say(text, item).message, text).toBe("Eso va en el muro, no en Mueble: haz clic en el muro sur y escríbelo otra vez.");
    }
    expect(JSON.stringify(w)).toBe(before);
    // Sin "cocina", un horno o una estufa son el aparato suelto de siempre.
    expect(say("horno eléctrico").message).toMatch(/^Horno de 600 x 600 x 550 mm en el muro norte, de 1700 a 2300 mm\./);
    expect(say("estufa eléctrica a 20 cm de la izquierda").message).toMatch(/^Estufa de piso de 600 x 900 x 600 mm en el muro norte, de 200 a 800 mm\./);
    expect(w.items.map((i) => i.name)).toEqual(["Mueble", "Horno", "Estufa de piso"]);
    // Con un punto del muro seleccionado la cocina va a ese muro, como siempre.
    const doc = setup();
    const sink = doc.say("punto de lavaplatos a 1,2 m de la izquierda");
    const built = doc.say("cocina con horno y estufa de inducción", sink.select!);
    expect(built.message).toBe(direct({ appliances: OVEN }, SINK).message);
  });
});
