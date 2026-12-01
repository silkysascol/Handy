import { describe, expect, it } from "vitest";
import {
  addFixture, addOpening, addPoint, addRoom, APPLIANCES, buildKitchen, checkWorld, createWorld, describeKitchen, housed, mergedModel, placeCabinet, planKitchen, runCommand,
  type KitchenApplianceOption, type KitchenOptions, type KitchenPlan, type Selection, type World,
} from "../src/index.js";

/** Cuarto "Cocina" con el muro norte libre y sin punto de gas, y las opciones de la orden sobre ese muro. `sink` pone el punto de lavaplatos. */
function kitchen(width = 4000, sink?: number, height = 2400) {
  const w = createWorld("Casa");
  const room = addRoom(w, { name: "Cocina", width, depth: 3000, height });
  if (sink !== undefined) addFixture(w, room.id, "lavaplatos", "north", sink);
  return { w, room, o: { roomId: room.id, wall: "north" } as KitchenOptions, north: { kind: "wall", roomId: room.id, wall: "north" } as Selection };
}
const T = (...types: KitchenApplianceOption["type"][]): KitchenApplianceOption[] => types.map((type) => ({ type }));
/** Un electrodoméstico que ya estaba en el muro norte, con sus medidas de costumbre. */
const put = (w: World, type: string, offset: number) => placeCabinet(w, { roomId: "cocina", wall: "north", offset, params: { width: APPLIANCES[type].width, height: APPLIANCES[type].height, depth: APPLIANCES[type].depth }, appliance: { type } });
/** La fila de bajos y aparatos, de izquierda a derecha: nombre, arranque y ancho. El horno va dentro de su mueble y no se lista. */
const row = (w: World) => w.items.filter((i) => i.wall === "north" && i.elevation < 900 && i.name !== "Horno").sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const uppers = (w: World) => w.items.filter((i) => i.elevation === 1500).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
const named = (w: World, name: string) => w.items.find((i) => i.name === name)!;
const issues = (w: World, code: RegExp) => checkWorld(w).filter((i) => code.test(i.code));
/** Dónde quedó el mueble del horno en el plan, o `undefined` si no se colocó. */
const ovenAt = (plan: KitchenPlan) => plan.modules.find((m) => m.role === "oven")?.offset;
const COOK = 'Bajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez.';
const CUTOUT = "Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno.";
const HOOD = "Sobre la estufa dejé libre para la campana.";

describe("horno sin punto de gas: su mueble es la zona de cocción", () => {
  it("escenario de referencia: nevera, lavaplatos, lavavajillas y el horno pegado a él, con la estufa eléctrica encima", () => {
    const { w, north } = kitchen();
    runCommand(w, north, "punto de lavaplatos a 1,2 m de la izquierda");
    const r = runCommand(w, north, "cocina con nevera, lavavajillas y horno");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Bajo horno", 2275, 600], ["Cajonera de cocina", 2875, 562], ["Bajo 1", 3437, 563]]);
    // El mueble y el aparato, igual que junto a una estufa de gas: abierto, con el horno entre sus costados, a 118 del piso.
    const box = named(w, "Bajo horno"), oven = named(w, "Horno");
    expect(box.params).toMatchObject({ width: 600, height: 900, depth: 600, doors: 0, shelves: 0, plinthHeight: 100, underCountertop: true });
    expect(oven).toMatchObject({ kind: "appliance", appliance: { type: "oven" }, offset: 2293, elevation: 118, params: { width: 564, height: 600, depth: 550 } });
    expect(housed(oven, box)).toBe(true);
    // Sobre él no va mueble: queda libre para la campana. Los altos siguen a los dos lados.
    expect(uppers(w)).toEqual([["Alto 1", 750, 600], ["Alto 2", 1350, 462], ["Alto 3", 1812, 463], ["Alto 4", 2875, 562], ["Alto 5", 3437, 563]]);
    expect(r.message.startsWith("Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 3 electrodoméstico(s) y 6 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo horno 600 (con Horno) · Cajonera de cocina 562 · Bajo 1 563. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 462 · Alto 3 463 · Alto 4 562 · Alto 5 563.")).toBe(true);
    // Las notas: la campana, la estufa eléctrica encima y el recorte de siempre. Ya no dice que el horno quedó sin colocar, ni habla del calado de una estufa de gas.
    for (const note of [HOOD, COOK, CUTOUT]) expect(r.message).toContain(note);
    expect(r.message).not.toMatch(/Horno: sin colocar|calado de la estufa/);
    expect(r.message).toContain("Falta por conectar: Nevera (una toma eléctrica); Lavavajillas (una toma eléctrica); Horno (una toma eléctrica).");
    // No se monta en nada, y el mueble entra al despiece como cualquier otro.
    expect(issues(w, /items-overlap|point-covered|gas-enclosed/)).toEqual([]);
    expect(mergedModel(w).panels.filter((p) => p.name.startsWith("Bajo horno · "))).toHaveLength(6);
  });

  it("sin lavavajillas deja un mueble de 600 entre el lavaplatos y el horno, y ahí va la cajonera", () => {
    const { w, o } = kitchen(4000, 1200);
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge", "oven") });
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Cajonera de cocina", 1675, 600], ["Bajo horno", 2275, 600], ["Bajo 1", 2875, 562], ["Bajo 2", 3437, 563]]);
    expect(named(w, "Cajonera de cocina").params.drawers).toBe(3);
    expect(plan.skipped).toEqual([]);
    expect(plan.notes).toEqual(expect.arrayContaining([HOOD, COOK, CUTOUT]));
  });

  it("sin lavaplatos ni nevera va hacia la derecha, con un mueble de 300 en la punta si el tramo da para eso y para otro al otro lado", () => {
    const { w, o } = kitchen();
    const { plan } = buildKitchen(w, { ...o, appliances: T("oven") });
    // Cuatro muebles de 0 a 3100, el último de cajones; el horno de 3100 a 3700 y un bajo de 300 en la punta.
    expect(row(w)).toEqual([["Bajo 1", 0, 775], ["Bajo 2", 775, 775], ["Bajo 3", 1550, 775], ["Cajonera de cocina", 2325, 775], ["Bajo horno", 3100, 600], ["Bajo 4", 3700, 300]]);
    expect(uppers(w)).toEqual([["Alto 1", 0, 775], ["Alto 2", 775, 775], ["Alto 3", 1550, 775], ["Alto 4", 2325, 775], ["Alto 5", 3700, 300]]);
    expect(describeKitchen(plan)[1]).toBe("De izquierda a derecha: Bajo 1 775 · Bajo 2 775 · Bajo 3 775 · Cajonera de cocina 775 · Bajo horno 600 (con Horno) · Bajo 4 300.");
    // Un tramo de 1200 todavía da para los dos muebles de 300; uno más corto no, y el horno va en la punta.
    expect(ovenAt(planKitchen(kitchen().w, { ...o, length: 1200, appliances: T("oven") }))).toBe(300);
    const short = kitchen();
    buildKitchen(short.w, { ...short.o, length: 1000, appliances: T("oven") });
    expect(row(short.w)).toEqual([["Cajonera de cocina", 0, 400], ["Bajo horno", 400, 600]]);
    // Con 600 justos la cocina es solo ese mueble.
    const only = planKitchen(kitchen().w, { ...o, length: 600, appliances: T("oven") });
    expect(only.modules.map((m) => [m.name, m.offset, m.params.width])).toEqual([["Bajo horno", 0, 600]]);
    expect(only.skipped).toEqual([]);
  });

  it("arrastra lo de la zona de cocción: campana solo si hay altos, y nada de eso con punto de gas en la fila", () => {
    // Sin altos, o en un cuarto donde no caben, no hay nota de campana; la de la estufa eléctrica sí.
    const low = planKitchen(kitchen().w, { roomId: "cocina", wall: "north", uppers: false, appliances: T("oven") });
    expect([low.notes.includes(HOOD), low.notes.includes(COOK), low.notes.includes(CUTOUT)]).toEqual([false, true, true]);
    const squat = planKitchen(kitchen(4000, undefined, 2150).w, { roomId: "cocina", wall: "north", appliances: T("oven") });
    expect([squat.notes.includes(HOOD), squat.notes.includes(COOK), squat.modules.some((m) => m.role === "upper")]).toEqual([false, true, false]);

    // Con punto de gas en la fila nada cambia: el horno va junto al módulo de la estufa, con altos encima, y la campana va sobre la estufa.
    const gas = kitchen(4000, 1200);
    addFixture(gas.w, gas.room.id, "estufa", "north", 2900);
    const { plan } = buildKitchen(gas.w, { ...gas.o, appliances: T("oven"), outlets: true });
    expect(row(gas.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Bajo 2", 1600, 500], ["Cajonera de cocina", 2100, 500], ["Bajo estufa", 2600, 600], ["Bajo horno", 3200, 600]]);
    expect(uppers(gas.w)).toEqual([["Alto 1", 0, 650], ["Alto 2", 650, 650], ["Alto 3", 1300, 650], ["Alto 4", 1950, 650], ["Alto 5", 3200, 800]]);
    expect(plan.notes).toEqual(expect.arrayContaining([HOOD, CUTOUT, "Calado de la estufa: 560 x 490 mm, a 50 del frente y a 2620 de la punta izquierda del mesón. Es para una estufa de empotrar: antes de cortar, confírmalo con su plantilla. Si es de piso, quita ese módulo y deja el espacio."]));
    expect(plan.notes).not.toContain(COOK);
    // Y sobre ese "Bajo horno" sí va una toma de mesón, en la vertical de la del horno.
    expect(plan.points.filter((p) => p.offset === 3500).map((p) => [p.name, p.height])).toEqual([["Toma · horno", 300], ["Toma · mesón", 1100]]);
    // Los motivos de cuando no sale junto a la estufa son los de siempre.
    const over = kitchen(4000, 2000);
    addFixture(over.w, over.room.id, "estufa", "north", 2300);
    expect(planKitchen(over.w, { ...over.o, appliances: T("oven") }).skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Va junto al módulo de la estufa y aquí no salió." }]);
    const tight = kitchen(1700, 400);
    addFixture(tight.w, tight.room.id, "estufa", "north", 1400);
    const none = planKitchen(tight.w, { ...tight.o, appliances: T("oven") });
    expect(none.skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Pide 600 mm junto al módulo de la estufa. Hay 300 mm a la izquierda y 0 a la derecha." }]);
    expect(none.modules.filter((m) => m.role !== "upper").map((m) => [m.name, m.offset])).toEqual([["Bajo lavaplatos", 0], ["Bajo 1", 800], ["Bajo estufa", 1100]]);
  });

  it("lado: el contrario a la nevera; sin nevera, el de más espacio libre; y si ese no da, el otro", () => {
    // Nevera a la derecha y lavaplatos en medio: nevera, lavaplatos, cocción, de derecha a izquierda.
    const left = kitchen(4000, 2000);
    buildKitchen(left.w, { ...left.o, appliances: [{ type: "fridge", side: "right" }, { type: "oven" }] });
    expect(row(left.w)).toEqual([["Cajonera de cocina", 0, 400], ["Bajo horno", 400, 600], ["Bajo 1", 1000, 600], ["Bajo lavaplatos", 1600, 800], ["Bajo 2", 2400, 425], ["Bajo 3", 2825, 425], ["Nevera", 3275, 700]]);
    // Con el lavaplatos a 1,2 m, a su izquierda solo quedan 800: va del lado de la nevera, a 450 de su hueco.
    const other = kitchen(4000, 1200);
    buildKitchen(other.w, { ...other.o, appliances: [{ type: "fridge", side: "right" }, { type: "oven" }] });
    expect(row(other.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Cajonera de cocina", 1600, 600], ["Bajo horno", 2200, 600], ["Bajo 2", 2800, 450], ["Nevera", 3275, 700]]);
    expect(named(other.w, "Bajo 2").params.doors).toBe(1);
    // Sin lavaplatos, hacia la punta contraria a la nevera.
    const end = kitchen();
    buildKitchen(end.w, { ...end.o, appliances: [{ type: "fridge", side: "right" }, { type: "oven" }] });
    expect(row(end.w).slice(0, 3)).toEqual([["Bajo 1", 0, 300], ["Bajo horno", 300, 600], ["Cajonera de cocina", 900, 583]]);
    const usual = kitchen();
    buildKitchen(usual.w, { ...usual.o, appliances: T("fridge", "oven") });
    expect(row(usual.w).slice(-3)).toEqual([["Cajonera de cocina", 2516, 584], ["Bajo horno", 3100, 600], ["Bajo 4", 3700, 300]]);
    // Sin nevera manda el espacio: 2400 a la derecha del lavaplatos contra 800, o 2600 a su izquierda contra 600.
    const roomy = kitchen(4000, 1200);
    buildKitchen(roomy.w, { ...roomy.o, appliances: T("oven") });
    expect(row(roomy.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Cajonera de cocina", 1600, 600], ["Bajo horno", 2200, 600], ["Bajo 2", 2800, 600], ["Bajo 3", 3400, 600]]);
    const mirror = kitchen(4000, 3000);
    buildKitchen(mirror.w, { ...mirror.o, appliances: T("oven") });
    expect(row(mirror.w)).toEqual([["Bajo 1", 0, 700], ["Cajonera de cocina", 700, 700], ["Bajo horno", 1400, 600], ["Bajo 2", 2000, 600], ["Bajo lavaplatos", 2600, 800], ["Bajo 3", 3400, 600]]);
    // Cuando cabe en los dos lados es cuando de verdad escoge. En 5 m, con la nevera a la izquierda y el lavaplatos al centro, entre los dos quedan 1350: cabría, pero va al otro lado.
    const wide = (sink: number, appliances: KitchenApplianceOption[]) => ovenAt(planKitchen(kitchen(5000, sink).w, { roomId: "cocina", wall: "north", length: 5000, appliances }));
    expect(wide(2500, T("fridge", "oven"))).toBe(3500);
    // Sin nevera, con 1600 a un lado y 2600 al otro, va al de 2600.
    expect([wide(2000, T("oven")), wide(3000, T("oven"))]).toEqual([3000, 1400]);
    // Con lo mismo a cada lado, 1600 y 1600, a la derecha.
    expect(ovenAt(planKitchen(kitchen(4000, 2000).w, { roomId: "cocina", wall: "north", appliances: T("oven") }))).toBe(3000);
  });

  it("sitio: mueble de 600 junto al lavaplatos, o de 300 a 599 si no da; si después sobraría menos de 300, se corre al final", () => {
    // A la derecha del lavaplatos (800 a 1600) quedan 1400, 1000, 900 y 850 mm.
    const at = (width: number) => { const k = kitchen(width, 1200); const { plan } = buildKitchen(k.w, { ...k.o, appliances: T("oven") }); return { plan, tail: row(k.w).slice(2) }; };
    // 1400: con el mueble de 600 sobrarían 200. El horno va al final y el mueble de en medio crece a 800.
    expect(at(3000).tail).toEqual([["Cajonera de cocina", 1600, 800], ["Bajo horno", 2400, 600]]);
    expect(at(3000).plan.notes.join(" ")).not.toMatch(/remate/);
    // 1000 y 900: el mueble de en medio queda de 400 y de 300.
    expect(at(2600).tail).toEqual([["Cajonera de cocina", 1600, 400], ["Bajo horno", 2000, 600]]);
    expect(at(2500).tail).toEqual([["Bajo 2", 1600, 300], ["Bajo horno", 1900, 600]]);
    // 850: no quedan los 300 de separación, y a la izquierda tampoco. No se coloca.
    expect(at(2450).plan.skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Pide 600 mm, a 300 o más del lavaplatos. Hay 800 mm libres a la izquierda del lavaplatos y 850 a la derecha." }]);
    // Hacia una nevera no se corre: con 1450 hasta ella, el mueble de en medio baja a 550 y quedan 300 hasta la nevera.
    const cold = kitchen(4000, 1200);
    put(cold.w, "fridge", 3050);
    const { plan } = buildKitchen(cold.w, { ...cold.o, appliances: T("oven") });
    expect([plan.from, plan.length]).toEqual([0, 3050]);
    expect(row(cold.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Cajonera de cocina", 1600, 550], ["Bajo horno", 2150, 600], ["Bajo 2", 2750, 300], ["Nevera", 3050, 700]]);
    // Tampoco si la nevera queda un poco más allá del final de la fila: cocina de 3 m y nevera en 3100. Sobran 200 después del horno y se quedan de remate.
    const past = kitchen(4200, 1200);
    put(past.w, "fridge", 3100);
    const cut = buildKitchen(past.w, { ...past.o, length: 3000, appliances: T("oven") });
    expect(row(past.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Cajonera de cocina", 1600, 600], ["Bajo horno", 2200, 600], ["Nevera", 3100, 700]]);
    expect(cut.plan.notes).toContain("Queda un remate de 200 mm a 2800 mm de la izquierda: se tapa con una regleta del mismo tablero.");
  });

  it("va pegado al lavavajillas, sea de 450 o uno que ya estaba", () => {
    const slim = kitchen(4000, 1200);
    buildKitchen(slim.w, { ...slim.o, appliances: [{ type: "fridge" }, { type: "dishwasher", width: 450 }, { type: "oven" }] });
    expect(row(slim.w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 450], ["Bajo horno", 2125, 600], ["Cajonera de cocina", 2725, 637], ["Bajo 1", 3362, 638]]);
    const old = kitchen(4000, 1200);
    put(old.w, "dishwasher", 1600);
    buildKitchen(old.w, { ...old.o, appliances: T("oven") });
    expect(row(old.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Lavavajillas", 1600, 600], ["Bajo horno", 2200, 600], ["Cajonera de cocina", 2800, 600], ["Bajo 2", 3400, 600]]);
    // Sigue pegado aunque después de él sobren menos de 300: en un muro de 3 m quedan 125, y van de remate en la punta, no entre los dos.
    const snug = kitchen(3000, 1200);
    const c = buildKitchen(snug.w, { ...snug.o, appliances: T("fridge", "dishwasher", "oven") });
    expect(row(snug.w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Bajo horno", 2275, 600]]);
    expect(c.plan.notes).toContain("Queda un remate de 125 mm a 2875 mm de la izquierda: se tapa con una regleta del mismo tablero.");
    // Nevera que ya estaba en la punta izquierda, fuera de la fila: lavaplatos, lavavajillas y horno siguen hacia la derecha.
    const far = kitchen(4000, 1500);
    put(far.w, "fridge", 0);
    buildKitchen(far.w, { ...far.o, appliances: T("oven", "dishwasher") });
    expect(row(far.w)).toEqual([["Nevera", 0, 700], ["Bajo 1", 700, 400], ["Bajo lavaplatos", 1100, 800], ["Lavavajillas", 1900, 600], ["Bajo horno", 2500, 600], ["Cajonera de cocina", 3100, 450], ["Bajo 2", 3550, 450]]);
  });

  it("queda a 300 mm o más de una nevera que ya estaba: junto al tramo, en medio de la fila o en la esquina del muro vecino", () => {
    // En la punta derecha, fuera de la fila: con lavaplatos va entre los dos, a 500 de ella; sin lavaplatos, hacia la otra punta.
    const beside = kitchen(4000, 1200);
    put(beside.w, "fridge", 3300);
    buildKitchen(beside.w, { ...beside.o, appliances: T("oven") });
    expect(row(beside.w)).toEqual([["Bajo 1", 0, 800], ["Bajo lavaplatos", 800, 800], ["Cajonera de cocina", 1600, 600], ["Bajo horno", 2200, 600], ["Bajo 2", 2800, 500], ["Nevera", 3300, 700]]);
    const alone = kitchen();
    put(alone.w, "fridge", 3300);
    expect(ovenAt(planKitchen(alone.w, { ...alone.o, appliances: T("oven") }))).toBe(300);
    // En medio de la fila (1800 a 2500): hacia la punta contraria a ella.
    const mid = kitchen();
    put(mid.w, "fridge", 1800);
    buildKitchen(mid.w, { ...mid.o, appliances: T("oven") });
    expect(row(mid.w)).toEqual([["Bajo 1", 0, 300], ["Bajo horno", 300, 600], ["Cajonera de cocina", 900, 450], ["Bajo 2", 1350, 450], ["Nevera", 1800, 700], ["Bajo 3", 2500, 600], ["Bajo 4", 3100, 450], ["Bajo 5", 3550, 450]]);
    // Dos neveras, de 1300 a 2000 y de 3000 a 3700. En la punta derecha quedan 300 y entre las dos, 1000: no caben los 300 de cada lado. Pasa al tramo siguiente, a 300 de la primera.
    const two = kitchen();
    put(two.w, "fridge", 1300);
    put(two.w, "fridge", 3000);
    const b = planKitchen(two.w, { ...two.o, uppers: false, appliances: T("oven") });
    expect([b.from, b.length]).toEqual([0, 4000]);
    expect(b.modules.map((m) => [m.name, m.offset, m.params.width])).toEqual([["Cajonera de cocina", 0, 400], ["Bajo horno", 400, 600], ["Bajo 1", 1000, 300], ["Bajo 2", 2000, 500], ["Bajo 3", 2500, 500], ["Bajo 4", 3700, 300]]);
    // Nevera del muro este, en la esquina: ocupa el muro norte de 3300 a 4000. Sin ella el horno iría a 2400; con ella va a la otra punta.
    const corner = kitchen();
    expect(ovenAt(planKitchen(corner.w, { ...corner.o, length: 3300, appliances: T("oven") }))).toBe(2400);
    placeCabinet(corner.w, { roomId: "cocina", wall: "east", offset: 0, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    const c = planKitchen(corner.w, { ...corner.o, appliances: T("oven") });
    expect([c.from, c.length, ovenAt(c)]).toEqual([0, 3300, 300]);
    // Una nevera separada 80 mm del muro no cuenta para la fila, que le pasa por delante. El horno sí la mira: no se le monta ni se le acerca.
    const loose = kitchen();
    placeCabinet(loose.w, { roomId: "cocina", wall: "north", offset: 3000, gap: 80, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    const d = planKitchen(loose.w, { ...loose.o, appliances: T("oven") });
    expect([d.from, d.length, ovenAt(d)]).toEqual([0, 4000, 300]);
    // Y parte los tramos libres del horno: con ella de 600 a 1300 en una cocina de 1900, quedan dos de 600 y en ninguno cabe a 300 de ella.
    const split = kitchen();
    placeCabinet(split.w, { roomId: "cocina", wall: "north", offset: 600, gap: 80, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    expect(planKitchen(split.w, { ...split.o, length: 1900, appliances: T("oven") }).skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Pide 600 mm, a 300 o más de la nevera. El tramo libre más largo mide 600 mm." }]);
  });

  it("si no cabe, no se coloca, el motivo dice cuánto pide y cuánto hay, y la cocina sale como sin pedirlo", () => {
    // Muro de 2,4 m con nevera: 125 mm entre la nevera y el lavaplatos y 725 a su derecha.
    const { w, o } = kitchen(2400, 1200);
    const reason = "Horno: sin colocar. Pide 600 mm, a 300 o más del lavaplatos y de la nevera. Hay 125 mm libres a la izquierda del lavaplatos y 725 a la derecha.";
    const plan = planKitchen(w, { ...o, appliances: T("fridge", "oven") }), plain = planKitchen(w, { ...o, appliances: T("fridge") });
    expect(plan.skipped).toEqual([{ type: "oven", reason }]);
    expect({ ...plan, skipped: [], notes: plan.notes.filter((n) => n !== reason) }).toEqual(plain);
    expect(plan.notes).not.toContain(COOK);
    buildKitchen(w, { ...o, appliances: T("fridge", "oven") });
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Bajo 1", 1675, 725]]);
    // Con otros aparatos en la fila prueba cada tramo libre, del lavaplatos hacia afuera. Lavaplatos de 0 a 800 y lavadora de 1100 a 1700: en los 300 de en medio no cabe, y va después de la lavadora, pegado a ella.
    const next = kitchen(4000, 400);
    put(next.w, "washer", 1100);
    buildKitchen(next.w, { ...next.o, appliances: T("oven") });
    expect(row(next.w)).toEqual([["Bajo lavaplatos", 0, 800], ["Bajo 1", 800, 300], ["Lavadora", 1100, 600], ["Bajo horno", 1700, 600], ["Cajonera de cocina", 2300, 566], ["Bajo 2", 2866, 566], ["Bajo 3", 3432, 568]]);
    // Si hay dos tramos del mismo lado donde cabe, va en el más cercano al lavaplatos: de 1600 a 2800, y no de 0 a 1000.
    const near = kitchen(4000, 3200);
    put(near.w, "washer", 1000);
    buildKitchen(near.w, { ...near.o, appliances: T("oven") });
    expect(row(near.w)).toEqual([["Bajo 1", 0, 500], ["Bajo 2", 500, 500], ["Lavadora", 1000, 600], ["Bajo horno", 1600, 600], ["Cajonera de cocina", 2200, 600], ["Bajo lavaplatos", 2800, 800], ["Bajo 3", 3600, 400]]);
    // Y si ninguno da, el motivo dice el más largo de cada lado: aquí quedan tramos de 300, 500 y 500 a la derecha.
    const none = kitchen(3300, 400);
    put(none.w, "washer", 1100);
    put(none.w, "dryer", 2200);
    expect(planKitchen(none.w, { ...none.o, appliances: T("oven") }).skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Pide 600 mm, a 300 o más del lavaplatos. Hay 0 mm libres a la izquierda del lavaplatos y 500 a la derecha." }]);
    // Sin lavaplatos: el tramo libre más largo, y la nevera solo se nombra si la hay.
    expect(planKitchen(kitchen().w, { ...o, length: 500, appliances: T("oven") }).skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Pide 600 mm. El tramo libre más largo mide 500 mm." }]);
    expect(planKitchen(kitchen().w, { ...o, length: 1300, appliances: T("fridge", "oven") }).skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Pide 600 mm, a 300 o más de la nevera. El tramo libre más largo mide 550 mm." }]);
  });

  it("con tomas: la del horno va detrás de él, y sobre su mueble no va toma de mesón", () => {
    const { w, room, o } = kitchen(4000, 1200);
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge", "dishwasher", "oven"), outlets: true });
    expect(plan.points.map((p) => [p.name, p.offset, p.height])).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 2575, 300], ["Toma · mesón", 1975, 1100], ["Toma · mesón", 3413, 1100]]);
    // Ninguna de mesón entre 2275 y 2875; la estufa eléctrica no recibe toma, lleva su circuito.
    expect(plan.points.filter((p) => !p.for && p.offset >= 2275 && p.offset <= 2875)).toEqual([]);
    expect(plan.points.some((p) => /estufa/i.test(p.name))).toBe(false);
    expect(describeKitchen(plan)[3]).toBe("Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; lavavajillas a 1975 y 300; horno a 2575 y 300; 2 sobre el mesón a 1100 del piso, a 1975 y 3413 mm.");
    // Los muebles no se mueven por pedir las tomas, y no queda aviso de conexión, de solape ni de toma tapada.
    const twin = kitchen(4000, 1200);
    buildKitchen(twin.w, { ...twin.o, appliances: T("fridge", "dishwasher", "oven") });
    expect(w.items).toEqual(twin.w.items);
    expect(room.points!.filter((p) => p.kind === "outlet")).toHaveLength(5);
    expect(issues(w, /missing-connection|point-covered|items-overlap|gas-near-electric/)).toEqual([]);
    // Solo el horno: su toma en el eje, y el mesón reparte las suyas a la izquierda de la zona de cocción. En los 300 de la punta no cabe ninguna.
    const only = planKitchen(kitchen().w, { ...o, appliances: T("oven"), outlets: true });
    expect(only.points.map((p) => [p.name, p.offset, p.height])).toEqual([["Toma · horno", 3400, 300], ["Toma · mesón", 558, 1100], ["Toma · mesón", 1575, 1100], ["Toma · mesón", 2592, 1100]]);
  });

  it("con estufa de piso sigue sobrando, y un punto de gas fuera de la fila no cuenta", () => {
    // Una estufa de piso que ya estaba, o una pedida aunque no tenga dónde ir: el horno sobra, como hoy.
    const old = kitchen();
    put(old.w, "range", 1000);
    const a = planKitchen(old.w, { ...old.o, appliances: T("oven") });
    expect(a.skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. La estufa de piso ya trae horno." }]);
    expect(a.modules.some((m) => m.role === "oven")).toBe(false);
    const asked = planKitchen(kitchen().w, { roomId: "cocina", wall: "north", appliances: T("range", "oven") });
    expect(asked.skipped.map((s) => s.reason)).toEqual(["Horno: sin colocar. La estufa de piso ya trae horno.", 'Estufa de piso: sin colocar. Va sobre el punto de gas y en este tramo no hay. Deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez.']);
    expect(asked.modules.filter((m) => m.role !== "upper").map((m) => m.params.width)).toEqual([800, 800, 800, 800, 800]);

    // Muro de 6 m con el gas a 5 m: la cocina va de 0 a 4000 y el punto queda fuera. El horno es la zona de cocción.
    const long = kitchen(6000);
    addPoint(long.w, long.room.id, { kind: "gas", wall: "north", offset: 5000 });
    const out = planKitchen(long.w, { ...long.o, appliances: T("oven") });
    expect([out.from, out.length, ovenAt(out)]).toEqual([0, 4000, 3100]);
    expect(out.notes).toContain(COOK);
    expect(out.modules.some((m) => m.role === "stove")).toBe(false);
    // La misma cocina arrancando en 2000 ya tiene el gas dentro: módulo de estufa sobre él y el horno a su lado, como siempre.
    const inside = planKitchen(long.w, { ...long.o, from: 2000, appliances: T("oven") });
    expect(inside.modules.filter((m) => m.role === "stove" || m.role === "oven").map((m) => [m.name, m.offset])).toEqual([["Bajo horno", 4100], ["Bajo estufa", 4700]]);
    expect(inside.notes).not.toContain(COOK);
    // El gas que queda detrás de un aparato que ya estaba es de ese aparato: tampoco cuenta.
    const dryer = kitchen();
    put(dryer.w, "dryer", 1000);
    addPoint(dryer.w, dryer.room.id, { kind: "gas", wall: "north", offset: 1300 });
    const behind = planKitchen(dryer.w, { ...dryer.o, appliances: T("oven") });
    expect([ovenAt(behind), behind.notes.includes(COOK)]).toEqual([3100, true]);
  });

  it("una estufa de piso pedida trae horno aunque ya estuviera en el muro, lejos de la fila", () => {
    // Estufa de piso en la punta derecha (3400 a 4000), lavaplatos a 1 m y cocina de 2,4 m: la estufa queda fuera de la fila.
    const { w, north } = kitchen();
    runCommand(w, north, "estufa de piso a 0 cm de la derecha");
    runCommand(w, north, "punto de lavaplatos a 1 m de la izquierda");
    const r = runCommand(w, north, "cocina de 2,4 m con estufa de piso y horno");
    expect(r.ok, r.message).toBe(true);
    expect(r.message).toContain("Estufa de piso: ya está en este muro. Queda en su sitio. Horno: sin colocar. La estufa de piso ya trae horno.");
    expect(r.message).not.toContain(COOK);
    expect(w.items.some((i) => i.name === "Bajo horno" || i.name === "Horno")).toBe(false);
    // Con punto de gas en la fila nada cambia: el horno busca sitio junto al módulo de la estufa, como siempre.
    const gas = kitchen();
    runCommand(gas.w, gas.north, "estufa de piso a 0 cm de la derecha");
    runCommand(gas.w, gas.north, "punto de lavaplatos a 1 m de la izquierda");
    runCommand(gas.w, gas.north, "punto de gas a 2 m de la izquierda");
    const g = runCommand(gas.w, gas.north, "cocina de 2,4 m con estufa de piso y horno");
    expect(g.message).toContain("Estufa de piso: ya está en este muro. Queda en su sitio. Horno: sin colocar. Pide 600 mm junto al módulo de la estufa.");
    // Sin pedirla, una estufa de piso del muro que no toca la fila no trae horno: el horno va como zona de cocción.
    const far = kitchen(6000);
    put(far.w, "range", 5400);
    const plan = planKitchen(far.w, { ...far.o, appliances: T("oven") });
    expect([plan.from, plan.length, ovenAt(plan)]).toEqual([0, 4000, 3100]);
    expect(plan.notes).toContain(COOK);
  });

  it("su puerta no queda contra lo que ya estaba al frente, si hay otro sitio; si no lo hay, no se coloca y lo dice", () => {
    // Nevera del muro oeste, a 70 cm de la esquina: queda frente al rincón izquierdo del muro norte. El lavaplatos a 1,5 m y la nevera nueva a la derecha.
    const { w, room, north } = kitchen();
    runCommand(w, { kind: "wall", roomId: room.id, wall: "west" }, "nevera a 70 cm de la derecha");
    runCommand(w, north, "punto de lavaplatos a 1,5 m de la izquierda");
    const r = runCommand(w, north, "cocina con nevera a la derecha y horno");
    expect(r.ok, r.message).toBe(true);
    // El lado preferido (izquierda del lavaplatos) tendría la nevera a 150 mm de la puerta: va al otro lado, a 300 de la nevera nueva.
    expect(row(w)).toEqual([["Bajo 1", 0, 550], ["Bajo 2", 550, 550], ["Bajo lavaplatos", 1100, 800], ["Cajonera de cocina", 1900, 450], ["Bajo horno", 2350, 600], ["Bajo 3", 2950, 300], ["Nevera", 3275, 700]]);
    expect(issues(w, /front-clearance/)).toEqual([]);
    // Un mueble del muro de enfrente a más de 800 mm del frente no estorba.
    const wide = kitchen(1500);
    placeCabinet(wide.w, { roomId: "cocina", wall: "south", offset: 0, name: "Alacena", params: { width: 1500, height: 2000, depth: 600 } });
    expect(ovenAt(planKitchen(wide.w, { roomId: "cocina", wall: "north", appliances: T("oven") }))).toBe(600);
    // En un cuarto de 1700 de fondo queda a 550: en ningún sitio queda libre su frente. No se coloca y el motivo dice qué estorba.
    const tight = createWorld("Casa");
    addRoom(tight, { name: "Cocina", width: 1500, depth: 1700, height: 2400 });
    placeCabinet(tight, { roomId: "cocina", wall: "south", offset: 0, name: "Alacena", params: { width: 1500, height: 2000, depth: 600 } });
    const none = planKitchen(tight, { roomId: "cocina", wall: "north", appliances: T("oven") });
    expect(none.skipped).toEqual([{ type: "oven", reason: "Horno: sin colocar. Donde cabe, Alacena quedaría a menos de 800 mm de su frente y la puerta no abriría." }]);
    expect(ovenAt(none)).toBeUndefined();
  });

  it("no va delante de un punto de agua o desagüe si hay otro sitio; si no lo hay, lo dice", () => {
    // Un segundo punto de agua a 2,5 m, bajo el mesón. El sitio de siempre (2275) quedaría delante: va después de él.
    const { w, north } = kitchen();
    runCommand(w, north, "punto de lavaplatos a 1,2 m de la izquierda");
    runCommand(w, north, "punto de agua a 2,5 m de la izquierda");
    const r = runCommand(w, north, "cocina con nevera y horno");
    expect(r.ok, r.message).toBe(true);
    expect(row(w)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Bajo 1", 1675, 432], ["Bajo 2", 2107, 433], ["Bajo horno", 2540, 600], ["Cajonera de cocina", 3140, 430], ["Bajo 3", 3570, 430]]);
    expect(r.message).not.toMatch(/queda delante/);
    // Lavaplatos en 0 a 800 y cocina de 1700: el horno solo cabe en 1100, delante del punto de agua de 1500. Va ahí y la nota lo dice.
    const only = kitchen(4000, 400);
    addPoint(only.w, only.room.id, { kind: "water", wall: "north", offset: 1500, height: 550 });
    const plan = planKitchen(only.w, { ...only.o, length: 1700, appliances: T("oven") });
    expect(ovenAt(plan)).toBe(1100);
    expect(plan.notes).toContain("Bajo horno: queda delante del punto de agua de 1500 mm. No cupo en otro sitio.");
    expect(planKitchen(kitchen(4000, 400).w, { ...only.o, length: 1700, appliances: T("oven") }).notes.join(" ")).not.toMatch(/queda delante/);
  });

  it("con el punto de gas en el borde de la cocina, la nota no dice que no hay: dice que queda fuera", () => {
    const { w, room, o } = kitchen();
    addPoint(w, room.id, { kind: "gas", wall: "north", offset: 3000 });
    const plan = planKitchen(w, { ...o, length: 3000, appliances: T("oven") });
    expect(plan.modules.filter((m) => m.role !== "upper").map((m) => [m.name, m.offset, m.params.width, m.params.doors])).toEqual([["Bajo 1", 0, 700, 2], ["Bajo 2", 700, 700, 2], ["Cajonera de cocina", 1400, 700, undefined], ["Bajo horno", 2100, 600, 0], ["Bajo 3", 2700, 300, 0]]);
    expect(plan.notes).toContain("Bajo horno: el punto de gas de 3000 mm queda en el borde, fuera de la cocina. Por eso la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz y pide la cocina de modo que ese punto quede dentro.");
    expect(plan.notes).not.toContain(COOK);
    // Un punto más lejos del borde no abre ningún mueble: la nota es la de siempre.
    const far = kitchen();
    addPoint(far.w, far.room.id, { kind: "gas", wall: "north", offset: 3100 });
    expect(planKitchen(far.w, { ...far.o, length: 3000, appliances: T("oven") }).notes).toContain(COOK);
  });

  it("en una cocina corta sin altos, la nota dice que fue por la campana, no por una ventana", () => {
    // 850 mm: remate de 250 y el mueble del horno. A los lados de la campana sobran 250.
    const short = planKitchen(kitchen().w, { roomId: "cocina", wall: "north", length: 850, appliances: T("oven") });
    expect(short.modules.some((m) => m.role === "upper")).toBe(false);
    expect(short.notes).toContain("No quedó tramo para muebles altos: a los lados de la campana sobran menos de 300 mm.");
    expect(short.notes.join(" ")).not.toMatch(/una ventana u otro mueble/);
    // Si de verdad hay una ventana a esa altura, la nota es la de siempre.
    const win = kitchen();
    addOpening(win.w, win.room.id, { wall: "north", type: "window", offset: 0, width: 4000, height: 600, sill: 1300 });
    expect(planKitchen(win.w, { roomId: "cocina", wall: "north", appliances: T("oven") }).notes).toContain("No quedó tramo libre para muebles altos: una ventana u otro mueble ocupa esa altura.");
  });

  it("reglas finas: el lado lo decide el lavaplatos, los 300 se miden desde el hueco de la nevera y una nevera suelta lejos del muro no es de la fila", () => {
    // Fila de 6 m con el lavaplatos en 1200 a 2000 y una nevera que ya estaba en 2200 a 2900: queda a la derecha del lavaplatos, aunque a la izquierda del centro de la fila. El horno va a la izquierda.
    const side = kitchen(6000, 1600);
    put(side.w, "fridge", 2200);
    expect(ovenAt(planKitchen(side.w, { ...side.o, length: 6000, appliances: T("oven") }))).toBe(0);
    // Muro de 3,7 m con la nevera nueva a la derecha: su hueco empieza en 2950 y el horno queda a 300 justos de él.
    const gap = kitchen(3700, 1200);
    expect(ovenAt(planKitchen(gap.w, { ...gap.o, appliances: [{ type: "fridge", side: "right" }, { type: "oven" }] }))).toBe(2050);
    // Una nevera a 700 mm del muro no se mete en los bajos: no es de las que el horno separa 300, solo estorba al frente de la puerta.
    const away = kitchen();
    placeCabinet(away.w, { roomId: "cocina", wall: "north", offset: 3000, gap: 700, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    expect(ovenAt(planKitchen(away.w, { ...away.o, appliances: T("oven") }))).toBe(2167);
  });

  it("no mueve la nevera, el módulo del lavaplatos ni el lavavajillas", () => {
    const cases: [number, number | undefined, KitchenApplianceOption[], ((w: World) => void)?][] = [
      [4000, 1200, T("fridge", "dishwasher")], [4000, 2000, [{ type: "fridge", side: "right" }, { type: "dishwasher", width: 450 }]], [4000, undefined, T("fridge")], [3200, 900, T("fridge", "dishwasher")], [2400, 1200, T("fridge", "dishwasher")],
      [4000, 1500, T("dishwasher"), (w) => put(w, "fridge", 0)], [5000, 3000, T("fridge", "dishwasher"), (w) => put(w, "washer", 1200)],
    ];
    for (const [width, sink, rest, before] of cases) {
      const k = kitchen(width, sink);
      before?.(k.w);
      const plain = planKitchen(k.w, { ...k.o, appliances: rest }), plan = planKitchen(k.w, { ...k.o, appliances: [...rest, { type: "oven" }] });
      const kept = (p: KitchenPlan) => [p.from, p.length, p.appliances.filter((a) => a.type !== "oven"), p.modules.filter((m) => m.role === "sink").map((m) => m.offset), p.skipped.filter((s) => s.type !== "oven")];
      expect(kept(plan), `${width} · ${sink}`).toEqual(kept(plain));
      // Y con el horno pedido primero o al final, lo mismo.
      expect(planKitchen(k.w, { ...k.o, appliances: [{ type: "oven" }, ...rest] }), `${width} · ${sink}`).toEqual(plan);
    }
  });

  it("nada a medias: el plan no toca el mundo y, si el horno no se puede colocar, no queda ni un mueble ni una toma", () => {
    const { w, room, o } = kitchen(4000, 1200);
    const all = { ...o, appliances: T("fridge", "dishwasher", "oven"), outlets: true };
    const before = JSON.stringify(w);
    planKitchen(w, all);
    expect(JSON.stringify(w)).toBe(before);
    const real = APPLIANCES.oven.depth;
    APPLIANCES.oven.depth = 100; // ningún electrodoméstico mide menos de 200 mm: placeCabinet lo rechaza
    try { expect(() => buildKitchen(w, all)).toThrow(/al menos 200 mm/); } finally { APPLIANCES.oven.depth = real; }
    expect(JSON.stringify(w)).toBe(before);
    // Primero los muebles, en el orden del plan, luego los aparatos y al final las tomas.
    const { items, points } = buildKitchen(w, all);
    expect(items.map((i) => i.id)).toEqual(["bajo-lavaplatos", "bajo-horno", "cajonera-de-cocina", "bajo-1", "puente-nevera", "alto-1", "alto-2", "alto-3", "alto-4", "alto-5", "nevera", "lavavajillas", "horno"]);
    expect(points.map((p) => p.id)).toEqual(["toma-nevera", "toma-lavavajillas", "toma-horno", "toma-meson", "toma-meson-2"]);
    expect(room.points!.filter((p) => p.kind === "outlet")).toHaveLength(5);
  });
});
