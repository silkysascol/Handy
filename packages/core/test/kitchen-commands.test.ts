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
    expect(row(order("cocina con nevera de 2 puertas de 90 cm").w)[0]).toEqual(["Nevera", 25, 900]);
    expect(row(order("cocina con nevera de 90.").w)[0]).toEqual(["Nevera", 25, 900]);
    expect(appliances(order("cocina con estufa de piso de 76 cm", TYPICAL).w)).toEqual([["range", 2520, 760]]);
    expect(appliances(order("cocina con nevecón de 91 y lavavajillas de 45", TYPICAL).w)).toEqual([["dishwasher", 350, 450]]);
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
    const { w, r } = order("cocina con horno y microondas");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual(FIVE);
    expect(appliances(w)).toEqual([]);
    expect(r.message).toContain("Horno: sin colocar. Va junto al módulo de la estufa y aquí no hay.");
    expect(r.message.endsWith(` ${OTHERS}`)).toBe(true);
    // "horno microondas" es un microondas, no un horno.
    const micro = order("cocina con horno microondas", TYPICAL);
    expect(micro.r.message).toBe(`${direct({}, TYPICAL).message} ${OTHERS}`);
    const washer = order("cocina con lavadora y nevera", TYPICAL);
    expect(appliances(washer.w)).toEqual([["fridge", 25, 700]]);
    expect(washer.r.message.endsWith(OTHERS)).toBe(true);
    expect(order("cocina con horno de torre", TYPICAL).r.message).toBe(`${direct({}, TYPICAL).message} ${OTHERS}`);
    // Negarlos o no nombrarlos no agrega la frase.
    for (const text of ["cocina sin lavadora", "cocina con nevera", "cocina con horno"]) expect(order(text, TYPICAL).r.message, text).not.toContain("La cocina solo acomoda");
  });

  it("acomoda el lavavajillas del ancho pedido junto al lavaplatos", () => {
    const { w, r } = order("cocina sin altos con lavavajillas de 45 cm", TYPICAL);
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Bajo 1", 0, 350], ["Lavavajillas", 350, 450], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo 3", 3200, 800]]);
    expect(named(w, "Bajo 1").params.countertop).toEqual({ span: 4000 });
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
  });

  it("escenario típico: el mensaje empieza con la fila de izquierda a derecha y queda seleccionado el primer mueble", () => {
    const two = order("cocina con nevera y lavavajillas", TYPICAL);
    expect(two.r.ok, two.r.message).toBe(true);
    expect(two.r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s) y 4 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800. Altos: Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    expect(two.r.message).toContain("Queda un remate de 125 mm a 750 mm de la izquierda");
    expect(two.r.message).toContain("Junto a un aparato que sobresale, el mueble lleva una sola puerta que abre hacia el otro lado.");
    expect(two.r.message.endsWith("Falta por conectar: Nevera (una toma eléctrica); Lavavajillas (una toma eléctrica).")).toBe(true);
    expect(two.w.items).toHaveLength(10);
    expect(two.w.items[0].name).toBe("Bajo lavaplatos");
    expect(two.r.select).toEqual({ kind: "item", itemId: two.w.items[0].id });
    expect(two.r.message).toBe(direct({ appliances: [{ type: "fridge" }, { type: "dishwasher" }] }, TYPICAL).message);

    const three = order("cocina con nevera, lavavajillas y horno", TYPICAL);
    expect(three.r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 3 electrodoméstico(s) y 4 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Bajo horno 600 (con Horno). Altos: Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.")).toBe(true);
    expect(three.r.message).toContain("Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.");
    expect(three.w.items).toHaveLength(11);
    expect(three.r.select).toEqual({ kind: "item", itemId: "bajo-lavaplatos" });
    // "con electrodomésticos" son esos tres.
    for (const text of ["cocina con electrodomésticos", "cocina con aparatos", "cocina con espacio para los electrodomésticos"]) expect(order(text, TYPICAL).r.message, text).toBe(three.r.message);
    expect(order("cocina con todos los electrodomésticos menos el horno", TYPICAL).r.message).toBe(two.r.message);
  });

  it("estufa de piso y nevera: el mensaje dice que el mesón va en 2 tramos", () => {
    const { w, r } = order("cocina con estufa de piso y nevera", { sink: 900, stove: 2300 });
    expect(r.ok, r.message).toBe(true);
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 5 bajo(s) con mesón en 2 tramos, 2 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Bajo 1 500 · Bajo lavaplatos 800 · Cajonera de cocina 700 · Estufa de piso 600 · Bajo 2 325 · Bajo 3 325 · Nevera 700.")).toBe(true);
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
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 6 bajo(s) con mesón en 2 tramos, 1 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Bajo 1 400 · Bajo lavaplatos 800 · Bajo 2 600 · Nevera 700 (ya estaba) · Cajonera de cocina 500 · Bajo estufa 600 · Bajo 3 400.")).toBe(true);
    expect(r.message).toContain("El mesón va en 2 tramos: 1800 y 1500 mm.");
    expect(w.items.filter((i) => i.kind === "appliance")).toHaveLength(1);
    expect(w.items).toHaveLength(12);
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
    // Nombrarlo de referencia tampoco lo quita si además se pide.
    expect(appliances(order("cocina con nevera y horno junto a la nevera", TYPICAL).w).map(([type]) => type)).toEqual(["fridge", "oven"]);
    expect(appliances(order("cocina con lavavajilla", TYPICAL).w)).toEqual([["dishwasher", 1600, 600]]);
    expect(appliances(order("cocina con lavaplatos eléctrico", TYPICAL).w)).toEqual([["dishwasher", 1600, 600]]);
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
    expect(order("cocina con isla").w.items.map((i) => i.name)).toEqual(["Isla"]);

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
