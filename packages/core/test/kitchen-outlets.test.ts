import { describe, expect, it } from "vitest";
import {
  addFixture, addOpening, addPoint, addRoom, APPLIANCES, buildKitchen, checkWorld, createWorld, describeKitchen, itemBox, KITCHEN_OUTLET_HINT, missingConnections, placeCabinet, planKitchen, runCommand,
  type ElectricPoint, type KitchenApplianceOption, type KitchenOptions, type Selection, type World,
} from "../src/index.js";

/** Cuarto "Cocina" de 4 x 3 x 2,4 con el muro norte libre. `sink` y `stove` ponen el punto de lavaplatos y el de gas. */
function kitchen(points: { sink?: number; stove?: number } = {}, width = 4000, height = 2400, name = "Cocina") {
  const w = createWorld("Casa");
  const room = addRoom(w, { name, width, depth: 3000, height });
  if (points.sink !== undefined) addFixture(w, room.id, "lavaplatos", "north", points.sink);
  if (points.stove !== undefined) addFixture(w, room.id, "estufa", "north", points.stove);
  const north: Selection = { kind: "wall", roomId: room.id, wall: "north" };
  return { w, room, north, o: { roomId: room.id, wall: "north", outlets: true } as KitchenOptions, say: (text: string, sel: Selection = north) => runCommand(w, sel, text) };
}
const T = (...types: KitchenApplianceOption["type"][]): KitchenApplianceOption[] => types.map((type) => ({ type }));
const TYPICAL = { sink: 1200, stove: 2900 };
const ALL = T("fridge", "dishwasher", "oven");
/** Lo que quedó a cierta altura, de izquierda a derecha: nombre, arranque y ancho. */
const at = (w: World, elevation: (e: number) => boolean) => w.items.filter((i) => elevation(i.elevation)).sort((a, b) => a.offset - b.offset).map((i) => [i.name, i.offset, i.params.width]);
/** Las tomas de una lista: nombre, distancia a la izquierda y altura. */
const taps = (points: { name: string; offset?: number; height?: number }[]) => points.map((p) => [p.name, p.offset, p.height]);
const outlets = (room: { points?: ElectricPoint[] }) => (room.points ?? []).filter((p) => p.kind === "outlet");
const issues = (w: World, code: RegExp) => checkWorld(w).filter((i) => code.test(i.code));
const text = (plan: Parameters<typeof describeKitchen>[0]) => describeKitchen(plan).join(" ");
const DONT_DRILL = "Al colgar los altos, no perfores en la vertical de las tomas: por ahí sube la tubería.";
const HINT = 'Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final.';

describe("la cocina pone sus tomas", () => {
  it("escenario de referencia: una toma detrás de cada aparato y las del mesón en su misma vertical", () => {
    const { w, room, say } = kitchen();
    say("punto de lavaplatos a 1,2 m de la izquierda");
    say("punto de gas a 2,9 m de la izquierda");
    const before = room.points!.length;
    const r = say("cocina con nevera, lavavajillas, horno y tomas");
    expect(r.ok, r.message).toBe(true);
    // La misma fila que sin tomas.
    expect(at(w, (e) => e < 1500)).toEqual([["Nevera", 25, 700], ["Bajo lavaplatos", 875, 800], ["Lavavajillas", 1675, 600], ["Bajo 1", 2275, 325], ["Bajo estufa", 2600, 600], ["Bajo horno", 3200, 600], ["Horno", 3218, 564]]);
    expect(w.items.find((i) => i.name === "Horno")!.elevation).toBe(118);
    expect(w.items.find((i) => i.name === "Bajo lavaplatos")!.params.countertop).toEqual({ span: 2925, cutouts: [{ kind: "sink", x: 50, y: 50, width: 730, depth: 440 }, { kind: "cooktop", x: 1745, y: 50, width: 560, depth: 490 }] });
    expect(at(w, (e) => e === 1500)).toEqual([["Alto 1", 750, 600], ["Alto 2", 1350, 625], ["Alto 3", 1975, 625], ["Alto 4", 3200, 800]]);
    const twin = kitchen();
    twin.say("punto de lavaplatos a 1,2 m de la izquierda");
    twin.say("punto de gas a 2,9 m de la izquierda");
    twin.say("cocina con nevera, lavavajillas y horno");
    expect(w.items).toEqual(twin.w.items);
    // Las tomas: zonas de mesón de 1675 a 2400 y de 3400 a 3800, una en cada una, sobre la toma del aparato que cae dentro.
    const made = room.points!.slice(before);
    expect(taps(made)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 1975, 1100], ["Toma · mesón", 3500, 1100]]);
    expect(made.every((p) => p.kind === "outlet" && p.gfci === true && p.wall === "north")).toBe(true);
    expect(made.map((p) => p.id)).toEqual(["toma-nevera", "toma-lavavajillas", "toma-horno", "toma-meson", "toma-meson-2"]);
    expect(issues(w, /missing-connection|gas-near-electric|outlet-near-water|point-covered/)).toEqual([]);
    expect(r.message).toContain("Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; lavavajillas a 1975 y 300; horno a 3500 y 300; 2 sobre el mesón a 1100 del piso, a 1975 y 3500 mm.");
    expect(r.message).toContain(DONT_DRILL);
    expect(r.message).not.toContain("Falta por conectar");
    expect(r.message).not.toContain(HINT);
    // Queda seleccionado el primer mueble, como siempre.
    expect(r.select).toEqual({ kind: "item", itemId: "bajo-lavaplatos" });
  });

  it("el plan trae las tomas y a quién sirven, y describeKitchen las dice después de los altos", () => {
    const { w, o } = kitchen(TYPICAL);
    const plan = planKitchen(w, { ...o, appliances: ALL });
    expect(plan.points).toEqual([
      { name: "Toma · nevera", offset: 375, height: 1200, for: "Nevera" },
      { name: "Toma · lavavajillas", offset: 1975, height: 300, for: "Lavavajillas" },
      { name: "Toma · horno", offset: 3500, height: 300, for: "Horno" },
      { name: "Toma · mesón", offset: 1975, height: 1100 },
      { name: "Toma · mesón", offset: 3500, height: 1100 },
    ]);
    const said = describeKitchen(plan);
    expect(said[2]).toBe("Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.");
    expect(said[3]).toBe("Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; lavavajillas a 1975 y 300; horno a 3500 y 300; 2 sobre el mesón a 1100 del piso, a 1975 y 3500 mm.");
    expect(plan.notes.at(-1)).toBe(DONT_DRILL);
    // Sin altos que colgar, esa nota sobra.
    const low = planKitchen(w, { ...o, uppers: false, appliances: ALL });
    expect(low.points).toEqual(plan.points);
    expect(low.notes).not.toContain(DONT_DRILL);
    // La estufa de piso no pide toma: su ficha solo pide gas.
    const range = planKitchen(kitchen({ sink: 900, stove: 2300 }).w, { ...o, appliances: T("range") });
    expect(range.points.filter((p) => p.for)).toEqual([]);
    expect(APPLIANCES.range.needs).toEqual(["gas"]);
  });

  it("sin aparatos y sin puntos: cuatro tomas sobre un mesón de 4 m", () => {
    const { w, room, say } = kitchen();
    const r = say("cocina con tomas");
    expect(r.ok, r.message).toBe(true);
    // El mesón va de 0 a 4000; sin los 50 mm de cada extremo quedan 3900: cuatro partes de 975, una toma en el centro de cada una.
    expect(taps(room.points!)).toEqual([["Toma · mesón", 538, 1100], ["Toma · mesón", 1513, 1100], ["Toma · mesón", 2488, 1100], ["Toma · mesón", 3463, 1100]]);
    expect(room.points!.map((p) => p.id)).toEqual(["toma-meson", "toma-meson-2", "toma-meson-3", "toma-meson-4"]);
    expect(room.points!.every((p) => p.gfci === true)).toBe(true);
    expect(r.message).toContain("Tomas nuevas, con protección GFCI: 4 sobre el mesón a 1100 del piso, a 538, 1513, 2488 y 3463 mm de la izquierda.");
    expect(r.message).toContain(DONT_DRILL);
    expect(w.items).toHaveLength(10);
    expect(issues(w, /point-covered|outlet-near-water|gas-near-electric/)).toEqual([]);
    // Con lavaplatos y estufa: nada sobre sus módulos ni a menos de 50 cm del gas.
    const typical = kitchen(TYPICAL);
    const plan = planKitchen(typical.w, typical.o);
    // Zonas: 50 a 800, 1600 a 2400 (hasta los 500 mm del gas) y 3400 a 3950.
    expect(taps(plan.points)).toEqual([["Toma · mesón", 425, 1100], ["Toma · mesón", 2000, 1100], ["Toma · mesón", 3675, 1100]]);
  });

  it("no repite la toma de mesón que ya estaba cerca del sitio calculado", () => {
    // Una toma a 1100 del piso a 375 mm del segundo sitio (1513) y a 600 del primero (538): sobra el segundo y el primero se queda.
    const { w, room, o } = kitchen();
    addPoint(w, room.id, { kind: "outlet", name: "Toma de mesón", wall: "north", offset: 1138, height: 1100 });
    expect(taps(planKitchen(w, o).points)).toEqual([["Toma · mesón", 538, 1100], ["Toma · mesón", 2488, 1100], ["Toma · mesón", 3463, 1100]]);
    // Cuenta entre 950 y 1450 mm de altura: una toma baja en el mismo sitio no es de mesón.
    for (const [height, n] of [[300, 4], [949, 4], [950, 3], [1450, 3], [1451, 4]]) {
      const other = kitchen();
      addPoint(other.w, other.room.id, { kind: "outlet", wall: "north", offset: 1500, height });
      expect(planKitchen(other.w, other.o).points, `toma a ${height}`).toHaveLength(n);
    }
    // Un interruptor ahí no es una toma.
    const sw = kitchen();
    addPoint(sw.w, sw.room.id, { kind: "switch", wall: "north", offset: 1500 });
    expect(planKitchen(sw.w, sw.o).points).toHaveLength(4);
    // Si ya están todas, no pone ninguna y lo dice.
    const full = kitchen();
    for (const offset of [538, 1513, 2488, 3463]) addPoint(full.w, full.room.id, { kind: "outlet", wall: "north", offset, height: 1100 });
    const none = buildKitchen(full.w, full.o);
    expect([none.plan.points, none.points]).toEqual([[], []]);
    expect(none.plan.notes).toContain("No puse tomas nuevas: las que ya están en el muro alcanzan.");
    expect(none.plan.notes).not.toContain(DONT_DRILL);
    expect(text(none.plan)).not.toContain("Tomas nuevas");
    expect(full.room.points).toHaveLength(4);
  });

  it("la nevera que ya tiene una toma a un metro o menos no recibe otra", () => {
    // La nevera va de 25 a 725: una toma en 1725 queda justo a un metro; en 1726, a más.
    const near = kitchen();
    addPoint(near.w, near.room.id, { kind: "outlet", wall: "north", offset: 1725 });
    const a = buildKitchen(near.w, { ...near.o, appliances: T("fridge") });
    expect(taps(a.plan.points)).toEqual([["Toma · mesón", 1283, 1100], ["Toma · mesón", 2350, 1100], ["Toma · mesón", 3417, 1100]]);
    expect(text(a.plan)).toContain("Tomas nuevas, con protección GFCI: 3 sobre el mesón a 1100 del piso, a 1283, 2350 y 3417 mm de la izquierda.");
    expect(text(a.plan)).not.toContain("Falta por conectar");
    expect(issues(near.w, /missing-connection/)).toEqual([]);
    const far = kitchen();
    addPoint(far.w, far.room.id, { kind: "outlet", wall: "north", offset: 1726 });
    const b = buildKitchen(far.w, { ...far.o, appliances: T("fridge") });
    expect(taps(b.plan.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · mesón", 1283, 1100], ["Toma · mesón", 2350, 1100], ["Toma · mesón", 3417, 1100]]);
    expect(text(b.plan)).toContain("Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; 3 sobre el mesón a 1100 del piso, a 1283, 2350 y 3417 mm.");
    expect(issues(far.w, /missing-connection/)).toEqual([]);
    // Los aparatos que ya estaban no reciben toma: solo los nuevos.
    const old = kitchen();
    placeCabinet(old.w, { roomId: old.room.id, wall: "north", offset: 1800, params: { width: 700, height: 1750, depth: 700 }, appliance: { type: "fridge" } });
    const c = planKitchen(old.w, { ...old.o, uppers: false });
    expect(c.appliances).toMatchObject([{ type: "fridge", existingId: "nevera" }]);
    expect(c.points.filter((p) => p.for)).toEqual([]);
  });

  it("junto al gas, la toma del horno se corre dentro de su ancho; si ni así cabe, no se pone y se dice", () => {
    // Segundo punto de gas a 3050: el eje del horno (3500) queda a 450 mm. Se corre a 3550, dentro del horno (3218 a 3782).
    const moved = kitchen(TYPICAL);
    addPoint(moved.w, moved.room.id, { kind: "gas", name: "Gas · calentador", wall: "north", offset: 3050 });
    const a = buildKitchen(moved.w, { ...moved.o, appliances: ALL });
    // La zona de mesón de la derecha queda de 3550 a 3800: menos de 300 mm, sin toma.
    expect(taps(a.plan.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3550, 300], ["Toma · mesón", 1975, 1100]]);
    expect(a.plan.notes).toContain("Toma · horno: va 50 mm a la derecha del eje de Horno, para quedar a 50 cm del punto de gas.");
    expect(text(a.plan)).not.toContain("Falta por conectar");
    expect(issues(moved.w, /missing-connection|gas-near-electric|outlet-near-water|point-covered/)).toEqual([]);
    // A 3250 no hay sitio entre 3278 y 3722 que quede a 50 cm: no se pone, y al horno le sigue faltando.
    const none = kitchen(TYPICAL);
    addPoint(none.w, none.room.id, { kind: "gas", name: "Gas · calentador", wall: "north", offset: 3250 });
    const b = buildKitchen(none.w, { ...none.o, appliances: ALL });
    expect(taps(b.plan.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · mesón", 1975, 1100]]);
    expect(b.plan.notes.slice(-3)).toEqual([DONT_DRILL, "Toma · horno: sin poner. Detrás de Horno quedaría a menos de 50 cm del punto de gas.", "Falta por conectar: Horno (una toma eléctrica)."]);
    expect(b.plan.notes).not.toContain(HINT);
    expect(issues(none.w, /missing-connection/).map((i) => i.itemId)).toEqual(["horno"]);
    expect(issues(none.w, /gas-near-electric|outlet-near-water|point-covered/)).toEqual([]);
    // Un punto de gas alto (calentador a 1300) no estorba a una toma a 300, pero sí a las del mesón.
    const high = kitchen(TYPICAL);
    addPoint(high.w, high.room.id, { kind: "gas", name: "Gas · calentador", wall: "north", offset: 1900, height: 1300 });
    const c = planKitchen(high.w, { ...high.o, appliances: ALL });
    expect(taps(c.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 3500, 1100]]);
    // La toma de la nevera va a 1200: un punto de gas a 700, a 425 mm de su eje, no la corre; uno a 900 sí, hacia el lado que la aleja.
    for (const [height, offset] of [[700, 375], [900, 300]]) {
      const fridge = kitchen({ stove: 2900 });
      addPoint(fridge.w, fridge.room.id, { kind: "gas", name: "Gas viejo", wall: "north", offset: 800, height });
      const d = planKitchen(fridge.w, { ...fridge.o, uppers: false, appliances: T("fridge") });
      expect(d.appliances[0]).toMatchObject({ type: "fridge", offset: 25 });
      expect(d.points[0], `gas a ${height}`).toEqual({ name: "Toma · nevera", offset, height: 1200, for: "Nevera" });
      expect(d.notes.includes("Toma · nevera: va 75 mm a la izquierda del eje de Nevera, para quedar a 50 cm del punto de gas."), `gas a ${height}`).toBe(height === 900);
    }
  });

  it("una ventana baja sobre el mesón deja sin tomas ese tramo", () => {
    // Ventana de 1600 a 2800 con antepecho a 1000: ocupa los 1100 mm. Con 40 mm de margen, las zonas son 50 a 1560 y 2840 a 3950.
    const low = kitchen();
    addOpening(low.w, low.room.id, { wall: "north", type: "window", offset: 1600, width: 1200, height: 1000, sill: 1000 });
    const a = buildKitchen(low.w, low.o);
    expect(taps(a.points)).toEqual([["Toma · mesón", 428, 1100], ["Toma · mesón", 1183, 1100], ["Toma · mesón", 3395, 1100]]);
    // Con el antepecho a 1200 la ventana no llega a esa altura: las cuatro de siempre.
    const high = kitchen();
    addOpening(high.w, high.room.id, { wall: "north", type: "window", offset: 1600, width: 1200, height: 1000, sill: 1200 });
    expect(taps(planKitchen(high.w, high.o).points).map(([, offset]) => offset)).toEqual([538, 1513, 2488, 3463]);
    // En un cuarto donde no cabe una toma a 1100 no se ponen, se dice y la cocina sale.
    const short = kitchen({}, 4000, 1150);
    const b = buildKitchen(short.w, short.o);
    expect([b.points, b.plan.points]).toEqual([[], []]);
    expect(b.plan.notes).toContain("Toma · mesón: 4 sin poner. El cuarto es muy bajo para esa altura.");
    expect(short.w.items).toHaveLength(5);
    expect(short.room.points).toBeUndefined();
  });

  it("con estufa de piso el mesón va en dos tramos y cada uno lleva las suyas", () => {
    const { w, room, o } = kitchen({ sink: 900, stove: 2300 });
    const { plan, points } = buildKitchen(w, { ...o, appliances: T("range", "fridge") });
    expect(at(w, (e) => e === 0)).toEqual([["Bajo 1", 0, 500], ["Bajo lavaplatos", 500, 800], ["Cajonera de cocina", 1300, 700], ["Estufa de piso", 2000, 600], ["Bajo 2", 2600, 325], ["Bajo 3", 2925, 325], ["Nevera", 3275, 700]]);
    expect(plan.notes).toContain("El mesón va en 2 tramos: 2000 y 650 mm.");
    // Tramo de 0 a 2000: zonas de 50 a 500 y de 1300 a 1800 (a 500 mm del gas, que está en 2300). Tramo de 2600 a 3250: zona de 2800 a 3250.
    expect(taps(points)).toEqual([["Toma · nevera", 3625, 1200], ["Toma · mesón", 275, 1100], ["Toma · mesón", 1550, 1100], ["Toma · mesón", 3025, 1100]]);
    expect(text(plan)).toContain("Tomas nuevas, con protección GFCI: nevera a 3625 mm de la izquierda y 1200 del piso; 3 sobre el mesón a 1100 del piso, a 275, 1550 y 3025 mm.");
    expect(text(plan)).not.toContain("Falta por conectar");
    expect(issues(w, /missing-connection|gas-near-electric|outlet-near-water|point-covered/)).toEqual([]);
    expect(room.points!.filter((p) => p.kind === "outlet")).toHaveLength(4);
  });

  it("las tomas no mueven nada: mismos muebles y aparatos, y planKitchen no toca el mundo", () => {
    for (const [points, appliances] of [[TYPICAL, ALL], [TYPICAL, []], [{}, T("fridge", "dishwasher")], [{ sink: 900, stove: 2300 }, T("range", "fridge")]] as const) {
      const { w, o } = kitchen(points);
      const before = JSON.stringify(w);
      const on = planKitchen(w, { ...o, appliances: [...appliances] }), off = planKitchen(w, { ...o, outlets: false, appliances: [...appliances] });
      expect(JSON.stringify(w)).toBe(before);
      expect([on.from, on.length, on.modules, on.appliances, on.skipped]).toEqual([off.from, off.length, off.modules, off.appliances, off.skipped]);
      expect(off.points).toEqual([]);
      // Las notas de siempre siguen, en su orden; solo cambian las de las tomas.
      const usual = (notes: string[]) => notes.filter((n) => n !== HINT && n !== DONT_DRILL && !/^Falta por conectar|^Toma · /.test(n));
      expect(usual(on.notes)).toEqual(usual(off.notes));
    }
  });

  it("sin pedirlas no hay tomas nuevas, y el mensaje enseña cómo pedirlas", () => {
    const { w, room, o } = kitchen(TYPICAL);
    const before = JSON.stringify(room.points);
    for (const outlets of [undefined, false]) {
      const plan = planKitchen(w, { ...o, outlets, appliances: ALL });
      expect(plan.points).toEqual([]);
      expect(plan.notes.slice(-2)).toEqual(["Falta por conectar: Nevera (una toma eléctrica); Lavavajillas (una toma eléctrica); Horno (una toma eléctrica).", HINT]);
      expect(text(plan)).not.toContain("Tomas nuevas");
      expect(plan.notes).not.toContain(DONT_DRILL);
    }
    const built = buildKitchen(w, { roomId: room.id, wall: "north", appliances: ALL });
    expect(built.points).toEqual([]);
    expect(JSON.stringify(room.points)).toBe(before);
    expect(issues(w, /missing-connection/)).toHaveLength(3);
    // Sin aparatos nuevos a los que les falte toma, la frase de ayuda no sale.
    const plain = kitchen(TYPICAL);
    expect(planKitchen(plain.w, { roomId: "cocina", wall: "north" }).notes).not.toContain(HINT);
    const ranged = kitchen({ sink: 900, stove: 2300 });
    expect(planKitchen(ranged.w, { roomId: "cocina", wall: "north", appliances: T("range") }).notes.join(" ")).not.toMatch(/Falta por conectar|pídela otra vez/);
    // Tampoco con las tomas ya puestas a mano: no falta nada.
    const wired = kitchen(TYPICAL);
    addPoint(wired.w, wired.room.id, { kind: "outlet", wall: "north", offset: 375, height: 1200 });
    addPoint(wired.w, wired.room.id, { kind: "outlet", wall: "north", offset: 1975, height: 1100 });
    expect(planKitchen(wired.w, { roomId: "cocina", wall: "north", appliances: T("fridge", "dishwasher") }).notes.join(" ")).not.toMatch(/Falta por conectar|pídela otra vez/);
  });

  it("nada a medias: si algo falla no quedan muebles, aparatos ni tomas", () => {
    // Falla un aparato después de los muebles: no queda nada, y los puntos son los de antes.
    const broken = kitchen({ sink: 1200 });
    const untouched = broken.room.points, was = JSON.stringify(broken.w);
    const real = APPLIANCES.dishwasher.depth;
    APPLIANCES.dishwasher.depth = 100; // ningún electrodoméstico mide menos de 200 mm: placeCabinet lo rechaza
    try { expect(() => buildKitchen(broken.w, { ...broken.o, appliances: T("dishwasher") })).toThrow(/al menos 200 mm/); } finally { APPLIANCES.dishwasher.depth = real; }
    expect(broken.w.items).toEqual([]);
    expect(broken.room.points).toBe(untouched);
    expect(JSON.stringify(broken.w)).toBe(was);

    // Falla la tercera toma, con dos ya puestas: vuelven los puntos de antes, los mismos y en el mismo orden.
    const { w, room, o } = kitchen(TYPICAL);
    const before = JSON.stringify(w), list = room.points!;
    let writes = 0, value: ElectricPoint[] | undefined = list;
    Object.defineProperty(room, "points", { configurable: true, enumerable: true, get: () => value, set: (v: ElectricPoint[] | undefined) => { if (++writes === 3) throw new Error("fallo forzado"); value = v; } });
    expect(() => buildKitchen(w, { ...o, appliances: ALL })).toThrow("fallo forzado");
    expect(writes).toBe(4); // dos tomas, la que falla y la vuelta atrás
    expect(room.points).toBe(list);
    expect(w.items).toEqual([]);
    expect(JSON.stringify(w)).toBe(before);

    // Y si la habitación no tenía lista de puntos, vuelve a no tenerla.
    const bare = kitchen();
    const clean = JSON.stringify(bare.w);
    let n = 0, held: ElectricPoint[] | undefined;
    Object.defineProperty(bare.room, "points", { configurable: true, enumerable: true, get: () => held, set: (v: ElectricPoint[] | undefined) => { if (++n === 2) throw new Error("fallo forzado"); held = v; } });
    expect(() => buildKitchen(bare.w, bare.o)).toThrow("fallo forzado");
    expect("points" in bare.room).toBe(false);
    expect(JSON.stringify(bare.w)).toBe(clean);
    // Sin el fallo, la misma orden sale completa.
    const ok = buildKitchen(bare.w, bare.o);
    expect([ok.items.length, ok.points.length, bare.room.points!.length]).toEqual([10, 4, 4]);
  });

  it("\"Falta por conectar\" cuenta las tomas del plan, y la del mesón también sirve al aparato que tiene debajo", () => {
    // Un punto de gas viejo detrás del lavavajillas, a 500 del piso: su toma no cabe. La del mesón, encima de él, le sirve.
    const { w, room, o } = kitchen(TYPICAL);
    addPoint(w, room.id, { kind: "gas", name: "Gas viejo", wall: "north", offset: 1975, height: 500 });
    const { plan } = buildKitchen(w, { ...o, appliances: T("fridge", "dishwasher") });
    expect(taps(plan.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · mesón", 2038, 1100], ["Toma · mesón", 3675, 1100]]);
    expect(plan.notes.slice(-2)).toEqual([DONT_DRILL, "Toma · lavavajillas: sin poner. Detrás de Lavavajillas quedaría a menos de 50 cm del punto de gas."]);
    for (const name of ["Nevera", "Lavavajillas"]) {
      const item = w.items.find((i) => i.name === name)!;
      expect(missingConnections(room, item.appliance!.type, itemBox(room, item)), name).toEqual([]);
    }
    expect(issues(w, /missing-connection|gas-near-electric|outlet-near-water|point-covered/)).toEqual([]);
    // Al lavavajillas sin agua cerca le sigue faltando el agua, no la toma. Eso no lo arregla pedir las tomas, así que la ayuda no sale.
    const dry = kitchen({ stove: 2900 });
    addPoint(dry.w, dry.room.id, { kind: "drain", wall: "north", offset: 1200 });
    const b = planKitchen(dry.w, { ...dry.o, appliances: T("dishwasher") });
    expect(b.points.map((p) => p.name)).toContain("Toma · lavavajillas");
    expect(b.notes.at(-1)).toBe("Falta por conectar: Lavavajillas (un punto de agua).");
    const c = planKitchen(dry.w, { ...dry.o, outlets: false, appliances: T("dishwasher") });
    expect(c.notes.slice(-2)).toEqual(["Falta por conectar: Lavavajillas (un punto de agua, una toma eléctrica).", HINT]);
    // Con una toma ya cerca y sin punto de agua, falta el agua y nada más: la frase de ayuda no sale, porque pedir las tomas no lo arregla.
    addPoint(dry.w, dry.room.id, { kind: "outlet", wall: "north", offset: 1975, height: 1100 });
    const d = planKitchen(dry.w, { ...dry.o, outlets: false, appliances: T("dishwasher") });
    expect(d.appliances.map((a) => a.name)).toEqual(["Lavavajillas"]);
    expect(d.notes.at(-1)).toBe("Falta por conectar: Lavavajillas (un punto de agua).");
    expect(d.notes).not.toContain(HINT);
  });

  it("la frase de ayuda dice que primero se deshace: la cocina ya está armada cuando se lee", () => {
    expect(HINT).toBe(KITCHEN_OUTLET_HINT);
    expect(HINT).toMatch(/deshaz/);
    // Seguirla tal cual funciona: deshacer (aquí, un mundo nuevo) y la misma orden con "y tomas" al final.
    const { w, room, say } = kitchen(TYPICAL);
    const first = say("cocina con nevera, lavavajillas y horno");
    expect(first.message.endsWith(HINT)).toBe(true);
    // Sin deshacer no hay dónde: la orden repetida no arma otra cocina encima ni deja tomas sueltas.
    const again = say("cocina con nevera, lavavajillas y horno y tomas");
    expect(again.ok).toBe(false);
    expect(outlets(room)).toEqual([]);
    const undone = kitchen(TYPICAL);
    const second = undone.say("cocina con nevera, lavavajillas y horno y tomas");
    expect(second.ok, second.message).toBe(true);
    expect(undone.w.items).toEqual(w.items);
    expect(outlets(undone.room)).toHaveLength(5);
    expect(second.message).not.toContain(HINT);
  });

  it("todas llevan protección GFCI, también en un cuarto que no es zona húmeda", () => {
    const { w, room, o } = kitchen(TYPICAL, 4000, 2400, "Sala");
    const { points } = buildKitchen(w, { ...o, appliances: ALL });
    expect(points).toHaveLength(5);
    expect(points.every((p) => p.gfci === true)).toBe(true);
    expect(outlets(room).every((p) => p.gfci === true)).toBe(true);
    // Una toma a mano en ese cuarto sale sin protección: la de la cocina la lleva porque la cocina la pide.
    expect(addPoint(w, room.id, { kind: "outlet", wall: "south" }).gfci).toBeUndefined();
  });

  it("sobre el módulo de la estufa y sobre una estufa de piso no van tomas, aunque el gas esté lejos de esa altura", () => {
    // Gas a 300 mm del piso: a 1100 ya no estorba, y el corte lo hace el módulo de la estufa (2600 a 3200).
    const low = kitchen({ sink: 1200 });
    addPoint(low.w, low.room.id, { kind: "gas", wall: "north", offset: 2900, height: 300 });
    const a = planKitchen(low.w, { ...low.o, appliances: ALL });
    expect(a.modules.find((m) => m.role === "stove")).toMatchObject({ offset: 2600, params: { width: 600 } });
    // Zonas: 1675 a 2600 y 3200 a 3800, cada una con una toma sobre la del aparato que tiene debajo.
    expect(taps(a.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 1975, 1100], ["Toma · mesón", 3500, 1100]]);
    // Una estufa de piso de 850 de alto que ya estaba queda bajo el mesón corrido, de 1700 a 2300: las tomas van a los lados.
    const old = kitchen();
    placeCabinet(old.w, { roomId: old.room.id, wall: "north", offset: 1700, params: { width: 600, height: 850, depth: 600 }, appliance: { type: "range" } });
    const b = planKitchen(old.w, { ...old.o, uppers: false });
    expect(b.modules[0].params.countertop).toEqual({ span: 4000 });
    // Zonas: 50 a 1700 y 2300 a 3950, dos tomas en cada una.
    expect(taps(b.points)).toEqual([["Toma · mesón", 463, 1100], ["Toma · mesón", 1288, 1100], ["Toma · mesón", 2713, 1100], ["Toma · mesón", 3538, 1100]]);
  });

  it("en una zona con varias tomas, las del mesón no se alinean con la del aparato", () => {
    // Lavaplatos a 2 m: el lavavajillas va de 1000 a 1600 y su toma en 1300. La zona de 50 a 1600 lleva dos tomas, en sus centros.
    const { w, o } = kitchen({ sink: 2000 });
    const plan = planKitchen(w, { ...o, uppers: false, appliances: T("dishwasher") });
    expect(taps(plan.points)).toEqual([["Toma · lavavajillas", 1300, 300], ["Toma · mesón", 438, 1100], ["Toma · mesón", 1213, 1100], ["Toma · mesón", 2788, 1100], ["Toma · mesón", 3563, 1100]]);
  });

  it("la toma de mesón que ya estaba cuenta hasta 60 cm, y la corrida por el gas llega hasta 60 mm del borde del aparato", () => {
    // Una toma a 1100 del piso en 2013: a 500 mm del segundo sitio (1513) y a 475 del tercero (2488). Sobran los dos.
    const near = kitchen();
    addPoint(near.w, near.room.id, { kind: "outlet", wall: "north", offset: 2013, height: 1100 });
    expect(taps(planKitchen(near.w, near.o).points)).toEqual([["Toma · mesón", 538, 1100], ["Toma · mesón", 3463, 1100]]);
    // Lavavajillas de 1600 a 2200, con un gas viejo en 1620 a 500 del piso: el primer sitio a 50 cm es 2120, a 80 mm del borde derecho.
    const edge = kitchen(TYPICAL);
    addPoint(edge.w, edge.room.id, { kind: "gas", name: "Gas viejo", wall: "north", offset: 1620, height: 500 });
    const plan = planKitchen(edge.w, { ...edge.o, uppers: false, appliances: T("dishwasher") });
    expect(plan.appliances).toMatchObject([{ type: "dishwasher", offset: 1600, params: { width: 600 } }]);
    expect(plan.points[0]).toEqual({ name: "Toma · lavavajillas", offset: 2120, height: 300, for: "Lavavajillas" });
    expect(plan.notes).toContain("Toma · lavavajillas: va 220 mm a la derecha del eje de Lavavajillas, para quedar a 50 cm del punto de gas.");
    // Con el gas 30 mm más allá, el sitio cae en 2150, a 50 mm del borde: ya no se pone.
    const out = kitchen(TYPICAL);
    addPoint(out.w, out.room.id, { kind: "gas", name: "Gas viejo", wall: "north", offset: 1650, height: 500 });
    const none = planKitchen(out.w, { ...out.o, uppers: false, appliances: T("dishwasher") });
    expect(none.points.filter((p) => p.for)).toEqual([]);
    expect(none.notes).toContain("Toma · lavavajillas: sin poner. Detrás de Lavavajillas quedaría a menos de 50 cm del punto de gas.");
  });

  it("no cae encima de otro punto del muro: se corre a un lado dentro de su zona, o no se pone y lo dice", () => {
    // Escenario de referencia con un interruptor a 3500 y 1100, justo donde va la segunda toma del mesón (zona de 3400 a 3800).
    const { w, room, say } = kitchen();
    say("punto de lavaplatos a 1,2 m de la izquierda");
    say("punto de gas a 2,9 m de la izquierda");
    expect(say("interruptor a 3,5 m de la izquierda").message).toBe("Interruptor en el muro norte, a 3500 mm de la izquierda y 1100 mm del piso.");
    const r = say("cocina con nevera, lavavajillas, horno y tomas");
    expect(r.ok, r.message).toBe(true);
    // A la izquierda se sale de la zona: va 150 mm a la derecha.
    expect(taps(outlets(room))).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 1975, 1100], ["Toma · mesón", 3650, 1100]]);
    expect(r.message).toContain("Toma · mesón: la de 3650 mm va corrida a un lado, porque en su sitio ya está Interruptor.");
    expect(issues(w, /missing-connection|gas-near-electric|outlet-near-water|point-covered/)).toEqual([]);
    // Ninguna toma nueva queda a menos de 100 mm de un punto que ya estaba.
    const crowded = (r: { points?: ElectricPoint[] }) => outlets(r).filter((p) => p.name.startsWith("Toma · ")).filter((p) => r.points!.some((q) => q !== p && !q.name.startsWith("Toma · ") && q.wall === p.wall && Math.abs(q.offset! - p.offset!) < 100 && Math.abs(q.height! - p.height!) < 100));
    expect(crowded(room)).toEqual([]);
    // Cuenta cualquier punto: de datos, de agua. Un punto de agua de lavadora a 1100, a 60 mm del primer sitio (425): la toma va a 150 mm de él.
    const wet = kitchen(TYPICAL);
    addPoint(wet.w, wet.room.id, { kind: "water", name: "Agua · lavadora", wall: "north", offset: 365, height: 1100 });
    const a = buildKitchen(wet.w, wet.o);
    expect(taps(a.points)).toEqual([["Toma · mesón", 515, 1100], ["Toma · mesón", 2000, 1100], ["Toma · mesón", 3675, 1100]]);
    expect(a.plan.notes).toContain("Toma · mesón: la de 515 mm va corrida a un lado, porque en su sitio ya está Agua · lavadora.");
    expect(crowded(wet.room)).toEqual([]);
    // A 100 mm o más, en altura o a lo largo, no estorba: el interruptor a 1200 del piso deja la toma en su sitio.
    for (const [offset, height] of [[3500, 1200], [3400, 1100], [3600, 1100]]) {
      const far = kitchen(TYPICAL);
      addPoint(far.w, far.room.id, { kind: "switch", wall: "north", offset, height });
      const plan = planKitchen(far.w, { ...far.o, appliances: ALL });
      expect(plan.points.at(-1), `interruptor en ${offset} a ${height}`).toEqual({ name: "Toma · mesón", offset: 3500, height: 1100 });
      expect(plan.notes.join(" "), `interruptor en ${offset} a ${height}`).not.toContain("corrida");
    }
    // Sin lado libre en la zona, no se pone y se dice: interruptores en 3500, 3650 y 3800.
    const full = kitchen(TYPICAL);
    for (const offset of [3500, 3650, 3800]) addPoint(full.w, full.room.id, { kind: "switch", wall: "north", offset, height: 1100 });
    const b = buildKitchen(full.w, { ...full.o, appliances: ALL });
    expect(taps(b.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 1975, 1100]]);
    expect(b.plan.notes).toContain("Toma · mesón: 1 sin poner. Ahí ya está Interruptor.");
    expect(crowded(full.room)).toEqual([]);
    // Corrida, no sale de su parte de la zona. Zona de 50 a 1300, con dos tomas (363 y 988); una fila de interruptores de 63 a 663 ocupa toda la primera parte, que llega hasta 675.
    const row = kitchen();
    addOpening(row.w, row.room.id, { wall: "north", type: "window", offset: 1340, width: 2600, height: 1000, sill: 1000 });
    for (const offset of [63, 213, 363, 513, 663]) addPoint(row.w, row.room.id, { kind: "switch", wall: "north", offset, height: 1100 });
    const d = planKitchen(row.w, { ...row.o, uppers: false });
    expect(taps(d.points)).toEqual([["Toma · mesón", 988, 1100]]);
    expect(d.notes).toContain("Toma · mesón: 1 sin poner. Ahí ya está Interruptor.");
    // Dos corridas hacia el mismo borde no se juntan: con interruptores en 63, 213, 363 y 513, la primera va a 663; con otros en 838, 988 y 1138, la segunda no va a 688 sino a 1288.
    const pair = kitchen();
    addOpening(pair.w, pair.room.id, { wall: "north", type: "window", offset: 1340, width: 2600, height: 1000, sill: 1000 });
    for (const offset of [63, 213, 363, 513, 838, 988, 1138]) addPoint(pair.w, pair.room.id, { kind: "switch", wall: "north", offset, height: 1100 });
    expect(taps(planKitchen(pair.w, { ...pair.o, uppers: false }).points)).toEqual([["Toma · mesón", 663, 1100], ["Toma · mesón", 1288, 1100]]);
    // El sitio nuevo tampoco repite una toma que ya estaba: con una en 2700, a 550 mm de 2150, la toma corrida va al otro lado, a 1700.
    const kept = kitchen(TYPICAL);
    addPoint(kept.w, kept.room.id, { kind: "switch", wall: "north", offset: 2000, height: 1100 });
    addPoint(kept.w, kept.room.id, { kind: "data", wall: "north", offset: 1850, height: 1100 });
    addPoint(kept.w, kept.room.id, { kind: "outlet", wall: "north", offset: 2700, height: 1100 });
    expect(taps(planKitchen(kept.w, kept.o).points)).toEqual([["Toma · mesón", 425, 1100], ["Toma · mesón", 1700, 1100], ["Toma · mesón", 3675, 1100]]);
    // La toma de un aparato tampoco: un punto de datos a 300 del piso en el eje del lavavajillas (1975) la corre 150 mm, y la del mesón la sigue.
    const data = kitchen(TYPICAL);
    addPoint(data.w, data.room.id, { kind: "data", wall: "north", offset: 1975, height: 300 });
    const c = buildKitchen(data.w, { ...data.o, appliances: ALL });
    expect(taps(c.points)).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1825, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 1825, 1100], ["Toma · mesón", 3500, 1100]]);
    expect(c.plan.notes).toContain("Toma · lavavajillas: va 150 mm a la izquierda del eje de Lavavajillas, porque ahí ya está Punto de datos.");
    expect(text(c.plan)).not.toContain("Falta por conectar");
    expect(crowded(data.room)).toEqual([]);
    expect(issues(data.w, /missing-connection|gas-near-electric|outlet-near-water/)).toEqual([]);
  });

  it("detrás de un mueble colgado que ya estaba no van tomas de mesón: ese tramo se salta, como una ventana", () => {
    // Repisa de 800 x 300 x 250 colgada a 1 m del piso, de 150 a 950. Con 40 mm de margen, la zona útil empieza en 990.
    const { w, room, say } = kitchen();
    placeCabinet(w, { roomId: room.id, wall: "north", offset: 150, elevation: 1000, name: "Repisa", params: { width: 800, height: 300, depth: 250 } });
    const r = say("cocina con tomas sin altos");
    expect(r.ok, r.message).toBe(true);
    // De 990 a 3950 son 2960 mm: tres tomas. De 50 a 110 no cabe ninguna.
    expect(taps(outlets(room))).toEqual([["Toma · mesón", 1483, 1100], ["Toma · mesón", 2470, 1100], ["Toma · mesón", 3457, 1100]]);
    expect(issues(w, /point-covered/)).toEqual([]);
    // Cuenta con el margen del aviso: una repisa que empieza a 1160 ya no tapa una toma a 1100, y una a 1159 sí.
    for (const [elevation, first] of [[1160, 538], [1159, 1483]]) {
      const high = kitchen();
      placeCabinet(high.w, { roomId: high.room.id, wall: "north", offset: 150, elevation, name: "Repisa", params: { width: 800, height: 300, depth: 250 } });
      const built = buildKitchen(high.w, { ...high.o, uppers: false });
      expect(built.points[0].offset, `repisa a ${elevation}`).toBe(first);
      expect(issues(high.w, /point-covered/), `repisa a ${elevation}`).toEqual([]);
    }
    // Una isla separada del muro no tapa nada.
    const island = kitchen();
    placeCabinet(island.w, { roomId: island.room.id, wall: "north", offset: 150, gap: 1200, name: "Isla", params: { width: 800, height: 1200, depth: 600 } });
    expect(taps(planKitchen(island.w, { ...island.o, uppers: false }).points).map(([, offset]) => offset)).toEqual([538, 1513, 2488, 3463]);
  });

  it("si no pone ninguna, dice la verdad: \"alcanzan\" solo cuando el mesón ya tiene las suyas", () => {
    // Cocina de 3 m con una ventana baja sobre todo el mesón, y una toma junto a donde irá la nevera.
    const { w, room, o } = kitchen({}, 3000);
    addOpening(w, room.id, { wall: "north", type: "window", offset: 800, width: 2100, height: 1000, sill: 1000 });
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 300 });
    const { plan, points } = buildKitchen(w, { ...o, appliances: T("fridge") });
    expect(points).toEqual([]);
    expect(plan.notes).toContain("No puse tomas nuevas: los aparatos ya tienen una a menos de un metro y sobre el mesón no quedó sitio libre.");
    expect(text(plan)).not.toContain("alcanzan");
    expect(text(plan)).not.toContain("Falta por conectar");
    // Sin aparatos, lo de siempre.
    const bare = kitchen({}, 3000);
    addOpening(bare.w, bare.room.id, { wall: "north", type: "window", offset: 800, width: 2100, height: 1000, sill: 1000 });
    addOpening(bare.w, bare.room.id, { wall: "north", type: "window", offset: 60, width: 700, height: 1000, sill: 1000 });
    expect(planKitchen(bare.w, bare.o).notes).toContain("No puse tomas nuevas: no quedó sitio libre para ellas sobre el mesón.");
    // Una estufa de piso no pide toma: no cuenta como aparato que ya la tiene.
    addPoint(bare.w, bare.room.id, { kind: "gas", wall: "north", offset: 1500 });
    const ranged = planKitchen(bare.w, { ...bare.o, appliances: T("range") });
    expect(ranged.appliances.map((a) => a.type)).toEqual(["range"]);
    expect(ranged.notes).toContain("No puse tomas nuevas: no quedó sitio libre para ellas sobre el mesón.");
    // Con la nevera servida y las del mesón ya puestas, sí alcanzan.
    const full = kitchen({}, 3000);
    for (const [offset, height] of [[300, 300], [1313, 1100], [2388, 1100]]) addPoint(full.w, full.room.id, { kind: "outlet", wall: "north", offset, height });
    const done = planKitchen(full.w, { ...full.o, appliances: T("fridge") });
    expect(done.points).toEqual([]);
    expect(done.notes).toContain("No puse tomas nuevas: las que ya están en el muro alcanzan.");
  });
});

describe("la toma de un aparato empotrado", () => {
  /** La cocina de referencia sin tomas: el horno queda de 3218 a 3782 y de 118 a 718 mm, dentro de "Bajo horno" (3200 a 3800). */
  function oven() {
    const k = kitchen(TYPICAL);
    buildKitchen(k.w, { roomId: k.room.id, wall: "north", appliances: T("oven") });
    return k;
  }
  const covered = (w: World) => issues(w, /point-covered/).map((i) => i.message);

  it("detrás del horno, dentro de su mueble, no cuenta como tapada", () => {
    const { w, room } = oven();
    addPoint(w, room.id, { kind: "outlet", wall: "north", offset: 3500, height: 300 });
    expect(covered(w)).toEqual([]);
    expect(issues(w, /missing-connection/)).toEqual([]);
    // En los bordes del horno también: hasta 3782 de lado, y de 118 a 718 de alto.
    for (const [offset, height] of [[3782, 118], [3782, 718]]) {
      const edge = oven();
      addPoint(edge.w, edge.room.id, { kind: "outlet", wall: "north", offset, height });
      expect(covered(edge.w), `${offset} a ${height}`).toEqual([]);
    }
    // En el borde izquierdo, a 18 mm del mueble vecino, la tapa ese vecino y no el del horno.
    const left = oven();
    addPoint(left.w, left.room.id, { kind: "outlet", wall: "north", offset: 3218, height: 300 });
    expect(covered(left.w)).toEqual(["Bajo estufa tapa toma del muro norte en Cocina. Si la necesitas, corre el mueble o hazle un calado en el fondo."]);
  });

  it("solo esa: lo demás que tapa el mueble sigue avisando", () => {
    // Un interruptor detrás del horno no se puede accionar.
    const sw = oven();
    addPoint(sw.w, sw.room.id, { kind: "switch", wall: "north", offset: 3500, height: 300 });
    expect(covered(sw.w)).toEqual(["Bajo horno tapa interruptor del muro norte en Cocina: no se podrá accionar. Corre el mueble o el interruptor."]);
    // Una toma dentro del mueble pero fuera del horno: encima de él, debajo, o detrás del costado.
    for (const [offset, height] of [[3500, 800], [3500, 100], [3790, 300]]) {
      const out = oven();
      addPoint(out.w, out.room.id, { kind: "outlet", wall: "north", offset, height });
      expect(covered(out.w), `${offset} a ${height}`).toEqual(["Bajo horno tapa toma del muro norte en Cocina. Si la necesitas, corre el mueble o hazle un calado en el fondo."]);
    }
    // Una toma detrás de otro mueble de la misma cocina, que no tiene nada empotrado.
    const plain = oven();
    addPoint(plain.w, plain.room.id, { kind: "outlet", wall: "north", offset: 400, height: 300 });
    expect(covered(plain.w)).toEqual(["Bajo 1 tapa toma del muro norte en Cocina. Si la necesitas, corre el mueble o hazle un calado en el fondo."]);
    // Un mueble cerrado con puertas no tiene nada empotrado: el horno delante de él es un solape, y la toma queda tapada.
    const closed = kitchen();
    placeCabinet(closed.w, { roomId: closed.room.id, wall: "north", offset: 1000, params: { width: 600, height: 900, depth: 600, doors: 2, plinthHeight: 100 } });
    placeCabinet(closed.w, { roomId: closed.room.id, wall: "north", offset: 1018, elevation: 118, params: { width: 564, height: 600, depth: 550 }, appliance: { type: "oven" } });
    addPoint(closed.w, closed.room.id, { kind: "outlet", wall: "north", offset: 1300, height: 300 });
    expect(covered(closed.w)).toHaveLength(1);
    expect(issues(closed.w, /items-overlap/)).toHaveLength(1);
    // Solo en el muro del mueble: "Bajo horno" en la esquina tapa con su costado una toma del muro de al lado, y eso sí se avisa.
    const corner = kitchen();
    placeCabinet(corner.w, { roomId: corner.room.id, wall: "north", offset: 3400, name: "Bajo horno", params: { width: 600, height: 900, depth: 600, doors: 0, shelves: 0, plinthHeight: 100 } });
    placeCabinet(corner.w, { roomId: corner.room.id, wall: "north", offset: 3418, elevation: 118, params: { width: 564, height: 600, depth: 550 }, appliance: { type: "oven" } });
    addPoint(corner.w, corner.room.id, { kind: "outlet", wall: "east", offset: 300, height: 300 });
    expect(covered(corner.w)).toEqual(["Bajo horno tapa toma del muro este en Cocina. Si la necesitas, corre el mueble o hazle un calado en el fondo."]);
  });

  it("en un mueble colgado no cuenta como tapada, pero sigue el aviso de no perforar en su vertical", () => {
    /** Alto abierto de 600 x 400 x 450 colgado a 1,5 m, con un microondas empotrado y una toma a `height` del piso. */
    const micro = (height: number) => {
      const k = kitchen();
      placeCabinet(k.w, { roomId: k.room.id, wall: "north", offset: 1000, elevation: 1500, name: "Alto micro", params: { width: 600, height: 400, depth: 450, doors: 0, shelves: 0 } });
      placeCabinet(k.w, { roomId: k.room.id, wall: "north", offset: 1050, elevation: 1518, params: { width: 500, height: 300, depth: 400 }, appliance: { type: "microwave" } });
      addPoint(k.w, k.room.id, { kind: "outlet", wall: "north", offset: 1300, height });
      return k.w;
    };
    const DRILL = "Alto micro se fija al muro norte sobre la vertical de toma (a 1300 mm de la izquierda): por ahí suele pasar la tubería. No perfores en esa franja de 200 mm, o comprueba antes con un detector.";
    // Detrás del microondas: no está tapada, pero el mueble se atornilla sobre su vertical.
    const behind = micro(1600);
    expect(covered(behind)).toEqual([]);
    expect(issues(behind, /drill-band/).map((i) => i.message)).toEqual([DRILL]);
    // Debajo del mueble, fuera de él: el mismo aviso de siempre.
    const under = micro(1400);
    expect(covered(under)).toEqual([]);
    expect(issues(under, /drill-band/).map((i) => i.message)).toEqual([DRILL]);
    // "Bajo horno" apoya en el piso y no se fija al muro: con su toma detrás no sale ningún aviso.
    const low = oven();
    addPoint(low.w, low.room.id, { kind: "outlet", wall: "north", offset: 3500, height: 300 });
    expect(issues(low.w, /drill-band|point-covered/).filter((i) => i.itemId === "bajo-horno")).toEqual([]);
  });

  it("dos puntos en la misma vertical dan un solo aviso de no perforar por mueble, con los dos nombres", () => {
    const { w, say } = kitchen();
    say("punto de lavaplatos a 1,2 m de la izquierda");
    say("punto de gas a 2,9 m de la izquierda");
    say("cocina con nevera, lavavajillas, horno y tomas");
    const drill = issues(w, /drill-band/).map((i) => [i.itemId, i.message.replace(/: por ahí.*$/, "")]);
    expect(drill).toEqual([
      // El puente se cuelga sobre la vertical de la toma de la nevera: es el único aviso que suma.
      ["puente-nevera", "Puente nevera se fija al muro norte sobre la vertical de toma · nevera (a 375 mm de la izquierda)"],
      // El agua y el desagüe del lavaplatos van en verticales distintas: cada una con su aviso, como siempre.
      ["alto-1", "Alto 1 se fija al muro norte sobre la vertical de agua · lavaplatos (a 1100 mm de la izquierda)"],
      ["alto-1", "Alto 1 se fija al muro norte sobre la vertical de desagüe · lavaplatos (a 1200 mm de la izquierda)"],
      // La toma del lavavajillas y la del mesón comparten vertical, y la del horno con la otra del mesón.
      ["alto-2", "Alto 2 se fija al muro norte sobre la vertical de toma · lavavajillas y toma · mesón (a 1975 mm de la izquierda)"],
      ["alto-3", "Alto 3 se fija al muro norte sobre la vertical de toma · lavavajillas y toma · mesón (a 1975 mm de la izquierda)"],
      ["alto-4", "Alto 4 se fija al muro norte sobre la vertical de toma · horno y toma · mesón (a 3500 mm de la izquierda)"],
    ]);
    // Con un solo punto, el texto de siempre, letra por letra.
    expect(issues(w, /drill-band/)[1].message).toBe("Alto 1 se fija al muro norte sobre la vertical de agua · lavaplatos (a 1100 mm de la izquierda): por ahí suele pasar la tubería. No perfores en esa franja de 200 mm, o comprueba antes con un detector.");
    // Tres en la misma vertical se dicen en lista, y dos con el mismo nombre, una vez.
    const three = kitchen();
    placeCabinet(three.w, { roomId: three.room.id, wall: "north", offset: 1000, elevation: 1500, name: "Alto", params: { width: 600, height: 700, depth: 350 } });
    addPoint(three.w, three.room.id, { kind: "outlet", wall: "north", offset: 1300, height: 300 });
    addPoint(three.w, three.room.id, { kind: "outlet", wall: "north", offset: 1300, height: 700 });
    expect(issues(three.w, /drill-band/).map((i) => i.message.replace(/: por ahí.*$/, ""))).toEqual(["Alto se fija al muro norte sobre la vertical de toma (a 1300 mm de la izquierda)"]);
    addPoint(three.w, three.room.id, { kind: "switch", wall: "north", offset: 1300, height: 1100 });
    addPoint(three.w, three.room.id, { kind: "data", wall: "north", offset: 1300, height: 500 });
    expect(issues(three.w, /drill-band/).map((i) => i.message.replace(/: por ahí.*$/, ""))).toEqual(["Alto se fija al muro norte sobre la vertical de toma, interruptor y punto de datos (a 1300 mm de la izquierda)"]);
  });
});

describe("la orden cocina con tomas", () => {
  /** La frase sobre el muro norte de un cuarto nuevo con lavaplatos y gas: el resultado y cómo quedó el mundo. */
  function order(phrase: string, points: { sink?: number; stove?: number } = TYPICAL) {
    const k = kitchen(points);
    return { ...k, r: k.say(phrase) };
  }
  /** El mensaje sin lo que hablan las tomas: lo demás debe salir igual con ellas y sin ellas. */
  const COUNT_NOTE = "La cantidad no se escoge: va una toma por aparato nuevo y una cada 1,2 m de mesón.";
  const rest = (message: string) => message.replace(/ Tomas nuevas, con protección GFCI: [^.]*\./, "").replace(` ${DONT_DRILL}`, "").replace(/ Falta por conectar: [^.]*\./, "").replace(` ${HINT}`, "").replace(` ${COUNT_NOTE}`, "");

  it("las palabras de tomas piden las tomas, con \"con\" o con \"y\" delante", () => {
    for (const [phrase, twin] of [
      ["cocina con tomas", "cocina"], ["cocina con sus tomas", "cocina"], ["cocina con enchufes", "cocina"], ["cocina con tomacorrientes", "cocina"], ["cocina con puntos eléctricos", "cocina"],
      ["cocina con nevera y tomas", "cocina con nevera"], ["cocina con nevera, lavavajillas, horno y tomas", "cocina con nevera, lavavajillas y horno"], ["cocina de 3 m con tomas sin altos", "cocina de 3 m sin altos"],
      ["ponme una cocina con nevera y con sus tomas", "ponme una cocina con nevera"], ["cocina con nevera y las tomas que necesite", "cocina con nevera"],
      // Otras formas corrientes: en medio de la lista, con "más", pidiéndolas aparte.
      ["cocina con nevera, lavavajillas y tomas", "cocina con nevera y lavavajillas"], ["cocina con horno, tomas y nevera", "cocina con horno y nevera"], ["cocina con nevera más tomas", "cocina con nevera"], ["cocina con nevera, ponle las tomas", "cocina con nevera"], ["Cocina con Nevera y Tomas eléctricas.", "Cocina con Nevera."],
      // Con cantidad o con "varias": se leen como "con tomas"; cuántas van lo decide la regla.
      ["cocina con 2 tomas", "cocina"], ["cocina con dos tomas", "cocina"], ["cocina con 4 enchufes", "cocina"], ["cocina con varias tomas", "cocina"], ["cocina con muchas tomas", "cocina"], ["cocina con suficientes tomas", "cocina"], ["cocina con bastantes enchufes", "cocina"], ["cocina con nevera y 2 tomas", "cocina con nevera"],
      // Otros arranques corrientes: "que tenga", "también", "no olvides".
      ["cocina que tenga tomas", "cocina"], ["cocina y también tomas", "cocina"], ["cocina con nevera y también tomas", "cocina con nevera"], ["cocina con nevera, no olvides las tomas", "cocina con nevera"], ["cocina con horno, que no falten las tomas", "cocina con horno"],
    ]) {
      const a = order(phrase), b = order(twin);
      expect(a.r.ok, `${phrase}: ${a.r.message}`).toBe(true);
      expect(outlets(a.room).length, phrase).toBeGreaterThan(0);
      expect(outlets(a.room).every((p) => p.name.startsWith("Toma · ") && p.gfci), phrase).toBe(true);
      expect(a.r.message, phrase).toContain("Tomas nuevas, con protección GFCI: ");
      // Los muebles y los aparatos son los de la misma frase sin tomas.
      expect(a.w.items, phrase).toEqual(b.w.items);
      expect(rest(a.r.message), phrase).toBe(rest(b.r.message));
      expect(outlets(b.room), twin).toEqual([]);
      // Si se pidió una cantidad, la respuesta dice que no se escoge.
      expect(a.r.message.endsWith(COUNT_NOTE), phrase).toBe(/\b(?:2|dos|4) (?:tomas|enchufes)/.test(phrase));
    }
    expect(order("cocina con 2 tomas").r.message).toContain("Tomas nuevas, con protección GFCI: 3 sobre el mesón a 1100 del piso, a 425, 2000 y 3675 mm de la izquierda.");
  });

  it("sin esas palabras, o negándolas, la cocina sale sin tomas", () => {
    for (const [phrase, twin] of [
      ["cocina", "cocina"], ["cocina con nevera", "cocina con nevera"], ["cocina sin tomas", "cocina"], ["cocina con nevera sin tomas", "cocina con nevera"], ["cocina con nevera, no pongas tomas", "cocina con nevera"], ["cocina con nevera pero sin enchufes", "cocina con nevera"],
      // "toma" como verbo, sin "con" ni "y" delante.
      ["cocina, toma todo el muro", "cocina"],
      ["cocina con nevera y sin tomas", "cocina con nevera"], ["cocina con nevera sin tomas ni altos", "cocina con nevera sin altos"], ["cocina sin nevera ni tomas", "cocina sin nevera"], ["cocina con horno, nada de tomas", "cocina con horno"],
      // Una toma de gas no es una toma eléctrica.
      ["cocina con tomas de gas", "cocina"],
      // En singular puede ser el verbo, también con "y" delante: no las pide.
      ["cocina con nevera y toma todo el muro", "cocina con nevera"],
      // Pedidas y negadas en la misma frase: manda el "sin".
      ["cocina con tomas pero sin enchufes", "cocina"], ["cocina con nevera y tomas, no pongas tomas", "cocina con nevera"],
      // El "no" que va después las niega a ellas, no al aparato de antes.
      ["cocina con nevera y tomas no", "cocina con nevera"], ["cocina con nevera y las tomas no", "cocina con nevera"], ["cocina con nevera, lavavajillas y tomas no", "cocina con nevera y lavavajillas"], ["cocina con horno y enchufes no", "cocina con horno"],
      ["cocina con horno pero nevera no, y tomas tampoco", "cocina con horno pero nevera no"], ["cocina con nevera y las tomas todavía no", "cocina con nevera"],
      // Y dejarlas para después también es no pedirlas.
      ["cocina con nevera y las tomas las pongo yo", "cocina con nevera"], ["cocina con nevera y las tomas después", "cocina con nevera"],
    ]) {
      const a = order(phrase), b = order(twin);
      expect(a.r.ok, `${phrase}: ${a.r.message}`).toBe(true);
      expect(outlets(a.room), phrase).toEqual([]);
      expect(a.r.message, phrase).toBe(b.r.message);
      expect(a.w.items, phrase).toEqual(b.w.items);
      expect(a.r.message, phrase).not.toContain("Tomas nuevas");
    }
    // La cocina con aparatos y sin tomas dice cómo pedirlas.
    expect(order("cocina con nevera sin tomas").r.message.endsWith(`Falta por conectar: Nevera (una toma eléctrica). ${HINT}`)).toBe(true);
    expect(order("cocina").r.message).not.toContain(HINT);
  });

  it("si la orden nombra tomas y no se leyó como pedido, la respuesta dice cómo pedirlas", () => {
    // En singular no se sabe si se piden todas: la cocina sale sin tomas y con la frase de ayuda, haya aparatos o no.
    for (const [phrase, twin] of [["cocina con toma", "cocina"], ["cocina con su toma", "cocina"], ["cocina con una toma", "cocina"], ["cocina con horno y su toma", "cocina con horno"], ["cocina, tomas incluidas", "cocina"]]) {
      const a = order(phrase), b = order(twin);
      expect(a.r.ok, `${phrase}: ${a.r.message}`).toBe(true);
      expect(outlets(a.room), phrase).toEqual([]);
      expect(a.w.items, phrase).toEqual(b.w.items);
      expect(a.r.message.endsWith(HINT), phrase).toBe(true);
      // Una sola vez, aunque a un aparato también le falte su toma.
      expect(a.r.message.split(HINT), phrase).toHaveLength(2);
      expect(rest(a.r.message), phrase).toBe(rest(b.r.message));
    }
    // Negadas, de agua o de gas, o "toma" como verbo: nada que enseñar.
    for (const phrase of ["cocina", "cocina sin tomas", "cocina, toma todo el muro", "cocina y toma todo el muro", "cocina con tomas de gas", "cocina con toma de agua", "cocina con las tomas no", "cocina sin toma"]) expect(order(phrase).r.message, phrase).not.toContain(HINT);
    // Pedidas, tampoco.
    expect(order("cocina con tomas").r.message).not.toContain(HINT);
  });

  it("las palabras de tomas no cambian lo demás que se lee: aparatos, anchos, punta, arranque, largo y \"sin altos\"", () => {
    for (const [phrase, twin, points] of [
      ["cocina de 2,4 m con nevera de 90 cm a la derecha sin altos y tomas", "cocina de 2,4 m con nevera de 90 cm a la derecha sin altos", {}],
      ["cocina con nevera a 20 cm de la izquierda y tomas", "cocina con nevera a 20 cm de la izquierda", {}],
      ["cocina a 20 cm de la izquierda con nevera y con sus tomas", "cocina a 20 cm de la izquierda con nevera", {}],
      ["cocina con tomas y nevera a la derecha", "cocina con nevera a la derecha", {}],
      ["cocina con la nevera pegada a la izquierda y enchufes", "cocina con la nevera pegada a la izquierda", {}],
      ["hazme una cocina en 3 m con tomas", "hazme una cocina en 3 m", {}],
      ["cocina integral de 2,4 m con tomas.", "cocina integral de 2,4 m.", {}],
      ["cocina sin altos con tomas", "cocina sin altos", TYPICAL],
      ["cocina con lavavajillas de 45 cm y tomas", "cocina con lavavajillas de 45 cm", TYPICAL],
      ["cocina con estufa de piso de 76 cm, nevera y tomas", "cocina con estufa de piso de 76 cm y nevera", TYPICAL],
      ["cocina con tomas sin nevera ni horno", "cocina sin nevera ni horno", TYPICAL],
      ["cocina con horno, no quiero nevera, con tomas", "cocina con horno, no quiero nevera", TYPICAL],
      ["cocina con electrodomésticos y tomas", "cocina con electrodomésticos", TYPICAL],
      ["cocina con todos los electrodomésticos y sus tomas", "cocina con todos los electrodomésticos", TYPICAL],
      // "tomas para los electrodomésticos" no pide los electrodomésticos.
      ["cocina con nevera y tomas para los electrodomésticos", "cocina con nevera", TYPICAL],
      ["cocina con horno y microondas y tomas", "cocina con horno y microondas", TYPICAL],
      ["cocina con estufa y lavaplatos a 20 cm de la izquierda y tomas", "cocina con estufa y lavaplatos a 20 cm de la izquierda", {}],
      // Lo que describe a las tomas es de las tomas: no es el largo de la cocina ni el ancho o la punta del aparato de antes.
      ["cocina con tomas de 110", "cocina", TYPICAL], ["cocina con tomas de 220", "cocina", TYPICAL], ["cocina con tomas de 20 amperios", "cocina", TYPICAL], ["cocina con tomas dobles", "cocina", TYPICAL], ["cocina con tomas de 110 v y nevera", "cocina con nevera", TYPICAL],
      ["cocina con nevera y tomas de 220", "cocina con nevera", TYPICAL], ["cocina con estufa de piso y tomas de 220", "cocina con estufa de piso", TYPICAL], ["cocina con nevera, tomas dobles y horno", "cocina con nevera y horno", TYPICAL],
      ["cocina con nevera y tomas a la derecha", "cocina con nevera", {}], ["cocina con nevera y tomas de 90 cm", "cocina con nevera", {}], ["cocina con nevera y enchufes pegados a la derecha", "cocina con nevera", {}], ["cocina con nevera con enchufes a 20 cm de la izquierda", "cocina con nevera; a 20 cm de la izquierda", TYPICAL],
      // Justo después de "cocina", lo que sigue sí es de la cocina: su largo o su arranque. Y una lista sigue siendo una lista.
      ["cocina con tomas de 3 m", "cocina de 3 m", {}], ["cocina integral con enchufes de 2,4 m sin altos", "cocina integral de 2,4 m sin altos", {}], ["cocina con tomas a 20 cm de la izquierda", "cocina a 20 cm de la izquierda", {}], ["cocina sin nevera, tomas y horno", "cocina sin nevera y horno", TYPICAL], ["cocina con horno, tomas, nevera a la derecha y lavavajillas", "cocina con horno, nevera a la derecha y lavavajillas", TYPICAL],
      ["cocina con nevera sin tomas de 220 y horno", "cocina con nevera y horno", TYPICAL],
    ] as const) {
      const a = order(phrase, points), b = order(twin, points);
      expect(a.r.ok, `${phrase}: ${a.r.message}`).toBe(true);
      expect(a.w.items, phrase).toEqual(b.w.items);
      expect(rest(a.r.message), phrase).toBe(rest(b.r.message));
      expect(outlets(a.room).length > 0, phrase).toBe(!/sin tomas/.test(phrase));
      expect(a.r.select, phrase).toEqual(b.r.select);
    }
    // Lo mismo que pedirle al motor la cocina con `outlets`.
    const direct = kitchen(TYPICAL);
    const { plan } = buildKitchen(direct.w, { ...direct.o, uppers: false, length: 3000, appliances: [{ type: "fridge", width: 900, side: "right" }] });
    const said = order("cocina de 3 m con nevera de 90 cm a la derecha y tomas, sin altos");
    expect(said.r.message).toBe(describeKitchen(plan).join(" "));
    expect(said.w).toEqual(direct.w);
  });

  it("\"toma de cocina\" es una toma: la palabra cocina solo dice de dónde es", () => {
    const a = order("toma de cocina a 1 m de la izquierda", {});
    expect(a.r.message).toBe("Toma en el muro norte, a 1000 mm de la izquierda y 300 mm del piso. Cocina es zona húmeda: sale con protección de falla a tierra (GFCI).");
    expect([a.w.items, taps(a.room.points!)]).toEqual([[], [["Toma", 1000, 300]]]);
    expect(a.r.select).toEqual({ kind: "point", roomId: "cocina", pointId: "toma" });
    const b = order("2 tomas de cocina", {});
    expect(b.r.message).toMatch(/^2 × Toma en el muro norte, a 1000, 3000 mm de la izquierda y 300 mm del piso\./);
    expect([b.w.items, taps(b.room.points!)]).toEqual([[], [["Toma", 1000, 300], ["Toma", 3000, 300]]]);
    const c = order("interruptor de cocina", {});
    expect(c.r.message).toBe("Interruptor en el muro norte, a 2000 mm de la izquierda y 1100 mm del piso.");
    expect([c.w.items, c.room.points!.map((p) => p.kind)]).toEqual([[], ["switch"]]);
    const d = order("enchufe para cocina a 50 cm de la derecha", {});
    expect(d.r.message).toMatch(/^Toma en el muro norte, a 3500 mm de la izquierda y 300 mm del piso\./);
    expect([d.w.items, taps(d.room.points!)]).toEqual([[], [["Toma", 3500, 300]]]);
    // También con algo entre la toma y "de cocina".
    expect(order("toma de mesón de cocina a 60 cm de la derecha", {}).r.message).toBe("Toma de mesón en el muro norte, a 3400 mm de la izquierda y 1100 mm del piso.");
    expect(order("toma doble para cocina", {}).w.items).toEqual([]);
    // Y con "con protección", "con GFCI" o "con tierra" entre la toma y "de cocina".
    const e = order("toma con protección de cocina a 1 m de la izquierda", {});
    expect(e.r.message).toBe("Toma en el muro norte, a 1000 mm de la izquierda y 300 mm del piso.");
    expect([e.w.items, taps(e.room.points!), e.room.points![0].gfci]).toEqual([[], [["Toma", 1000, 300]], true]);
    for (const phrase of ["toma con gfci para cocina", "toma con tierra para cocina", "enchufe con polo a tierra de cocina", "2 tomas con protección para cocina"]) {
      const f = order(phrase, {});
      expect(f.r.message, phrase).toMatch(/^(?:2 × )?Toma en el muro norte/);
      expect(f.w.items, phrase).toEqual([]);
    }
    // "con" delante de otra cosa sigue pidiendo la cocina: la toma y la cocina son dos pedidos.
    for (const phrase of ["toma con cocina", "tomas con nevera de cocina", "toma y cocina"]) expect(order(phrase, {}).w.items.length, phrase).toBeGreaterThan(0);
    // Si la cocina se pide después, sigue siendo la orden de la cocina.
    for (const phrase of ["toma el muro y haz una cocina", "cocina con nevera", "pon una cocina"]) expect(order(phrase, {}).r.message, phrase).toMatch(/^Cocina de 4000 mm/);
  });

  it("con otra cosa seleccionada todo responde como antes", () => {
    const { w, room, say } = kitchen(TYPICAL);
    const whole: Selection = { kind: "room", roomId: room.id };
    const ON_A_WALL = 'La cocina se arma sobre un muro: haz clic en el muro y escribe "cocina" o "cocina con nevera y lavavajillas".';
    // Habitación: la cocina pide un muro, con tomas o sin ellas; y las tomas sueltas también.
    for (const phrase of ["cocina con tomas", "cocina con nevera y tomas", "ponme una cocina con nevera y con sus tomas"]) expect(say(phrase, whole).message, phrase).toBe(ON_A_WALL);
    for (const phrase of ["toma de cocina a 1 m de la izquierda", "2 tomas de cocina", "interruptor de cocina", "enchufe para cocina a 50 cm de la derecha", "tomas de cocina"]) expect(say(phrase, whole).message, phrase).toMatch(/^Las tomas y los interruptores van en un muro/);
    expect(w.items).toEqual([]);
    expect(outlets(room)).toEqual([]);
    // Con un punto del muro seleccionado, la cocina con tomas va a ese muro; "toma de cocina a 2 m" mueve el punto, como antes.
    const gas: Selection = { kind: "point", roomId: room.id, pointId: "gas-estufa" };
    expect(say("toma de cocina a 2,8 m de la izquierda", gas).message).toBe("Gas · estufa: a 2800 mm de la izquierda y 700 mm del piso, en el muro norte.");
    expect(say("a 2,9 m de la izquierda", gas).message).toBe("Gas · estufa: a 2900 mm de la izquierda y 700 mm del piso, en el muro norte.");
    const built = say("cocina con nevera, lavavajillas, horno y tomas", gas);
    expect(built.message).toMatch(/^Cocina de 4000 mm en el muro norte.*Tomas nuevas, con protección GFCI: nevera a 375 mm/);
    expect(taps(outlets(room))).toEqual([["Toma · nevera", 375, 1200], ["Toma · lavavajillas", 1975, 300], ["Toma · horno", 3500, 300], ["Toma · mesón", 1975, 1100], ["Toma · mesón", 3500, 1100]]);
    // Con un mueble de la cocina seleccionado, nada de esto lo mueve.
    const before = JSON.stringify(w);
    for (const phrase of ["cocina con tomas", "toma de cocina a 1 m de la izquierda", "2 tomas de cocina", "y tomas"]) expect(say(phrase, built.select!).message, phrase).toBe("Eso va en el muro, no en Bajo lavaplatos: haz clic en el muro norte y escríbelo otra vez.");
    expect(JSON.stringify(w)).toBe(before);
    // Con una de las tomas nuevas seleccionada se mueve o se quita como cualquier otra.
    const tap: Selection = { kind: "point", roomId: room.id, pointId: "toma-meson-2" };
    expect(say("muévela 10 cm a la derecha", tap).message).toBe("Toma · mesón: a 3600 mm de la izquierda y 1100 mm del piso, en el muro norte.");
    expect(say("quítala", tap).message).toBe("Toma · mesón: ya no está en Cocina.");
    // Lo que ya funcionaba en el muro y en el cuarto sigue igual.
    const other = kitchen();
    expect(other.say("toma de mesón a 60 cm de la derecha").message).toBe("Toma de mesón en el muro norte, a 3400 mm de la izquierda y 1100 mm del piso.");
    expect(other.say("reparte las tomas", { kind: "room", roomId: "cocina" }).message).toMatch(/^\d+ toma\(s\) repartidas en Cocina a 300 mm del piso/);
  });
});
