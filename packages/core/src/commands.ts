import type { Joinery } from "./model/index.js";
import { defaultFloorSpec, planFloor, type FloorSpec } from "./flooring.js";
import type { FrameOptions } from "./generators/frame.js";
import { COUNTERTOPS, counterThickness, countertopMaterial, countertopWords, droppedCutoutsNote, pickJoints, type CountertopMaterial } from "./generators/cabinet.js";
import { profileBySide } from "./profiles.js";
import { compassName, setSite } from "./sun.js";
import { buildKitchen, describeKitchen, KITCHEN_OUTLET_HINT, planKitchen, type KitchenApplianceOption, type KitchenApplianceType, type KitchenCornerOption, type KitchenIslandOption, type KitchenOptions } from "./kitchen.js";
import { APPLIANCES } from "./appliances.js";
import { addFixture, FIXTURES, addPoint, isWetRoom, POINT_HEIGHT, removePoint, spreadOutlets, updatePoint } from "./electrical.js";
import {
  addBlock, addCutout, addInnerWall, blockProblem, cutoutProblem, roomArea, addOpening, addRoom, attachRoom, blockWalls, describeDoor, describeRoomMove, innerWallRect, isCutout, moveRoom, roomShape, splitWallNote, SHAPE_WORDS, describeWallMove, doorHinge, doorSideText, doorSwing, frontDepth, moveWall, neighborAcross, openingAxisSpan, OPPOSITE, removeBlock, updateBlock, getRoom, itemModel, placeCabinet, removeItem, removeOpening, roomSpan, rotateItem, slideNote, updateItem, updateOpening, updateRoom,
  wallLength, WALL_NAMES, type DoorHinge, type DoorSwing, type Opening, type PlacedItem, type Room, type WallSide, type World,
} from "./world.js";

/**
 * Comandos en español acotados a lo que el usuario tiene seleccionado. La idea: hacer clic en un muro
 * y escribir "pon una puerta de 80 x 205 a 2 m de la izquierda". Es un intérprete determinista y pequeño;
 * lo que no entiende se devuelve con `understood: false` para que lo resuelva la IA del usuario.
 */
export type Selection =
  | { kind: "wall"; roomId: string; wall: WallSide }
  | { kind: "item"; itemId: string }
  | { kind: "opening"; roomId: string; openingId: string }
  | { kind: "room"; roomId: string }
  /** Una toma, un interruptor, un punto de datos o una luz. */
  | { kind: "point"; roomId: string; pointId: string }
  /** Una columna, un buitrón o una esquina cerrada de una habitación. */
  | { kind: "block"; roomId: string; blockId: string }
  /** Nada seleccionado: órdenes sobre el mundo, como crear una habitación. */
  | { kind: "world" };

export interface CommandResult {
  ok: boolean;
  /** false = el intérprete local no reconoció la orden; pásala a la IA. */
  understood: boolean;
  message: string;
  /** Qué debería quedar seleccionado tras el cambio. null = nada (se borró). */
  select?: Selection | null;
}

const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/(\d),(\d)/g, "$1.$2").replace(/\s+/g, " ").trim();

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const UNIT = String.raw`(mm|milimetros?|cm|centimetros?|metros?|mts?|m)?`;

/**
 * Convierte a milímetros. Sin unidad se interpreta como se habla en obra: menos de 10 son metros ("a 2
 * de la izquierda"), menos de 300 son centímetros ("puerta de 80 x 205", "antepecho 110") y el resto
 * milímetros ("ancho 900"). La respuesta siempre repite la medida en mm para que el usuario la confirme.
 */
export function toMm(value: number, unit?: string): number {
  const u = unit ?? "";
  if (u.startsWith("mm") || u.startsWith("mil")) return Math.round(value);
  if (u.startsWith("cm") || u.startsWith("cen")) return Math.round(value * 10);
  if (u.startsWith("m")) return Math.round(value * 1000);
  if (value < 10) return Math.round(value * 1000);
  if (value < 300) return Math.round(value * 10);
  return Math.round(value);
}

/** "80 x 205 cm", "800x2000x500": la unidad del último número vale para los que no traen. */
function parseDims(t: string): number[] | undefined {
  const m = t.match(new RegExp(`${NUM} ?${UNIT} ?(?:x|por) ?${NUM} ?${UNIT}(?: ?(?:x|por) ?${NUM} ?${UNIT})?`));
  if (!m) return undefined;
  const raw: [string, string | undefined][] = [[m[1], m[2]], [m[3], m[4]]];
  if (m[5]) raw.push([m[5], m[6]]);
  const lastUnit = [...raw].reverse().find(([, u]) => u)?.[1];
  // Sin ninguna unidad, el grupo entero comparte escala: "800 x 2000 x 250" son todos milímetros.
  const groupUnit = lastUnit ?? (Math.max(...raw.map(([v]) => Number(v))) >= 300 ? "mm" : undefined);
  return raw.map(([v, u]) => toMm(Number(v), u ?? groupUnit));
}

/** Longitud que sigue a una palabra clave: lengthAfter("grosor de 20 cm", "grosor") → 200. */
function lengthAfter(t: string, keyword: string): number | undefined {
  const m = t.match(new RegExp(`(?:${keyword})(?: de| a| en)? ${NUM} ?${UNIT}`));
  return m ? toMm(Number(m[1]), m[2]) : undefined;
}

/** "a 1,5 m del piso" → 1500 */
function fromFloor(t: string): number | undefined {
  const m = t.match(new RegExp(`a ${NUM} ?${UNIT} del (?:piso|suelo)`));
  return m ? toMm(Number(m[1]), m[2]) : undefined;
}

function firstLength(t: string): number | undefined {
  const m = t.match(new RegExp(`${NUM} ?${UNIT}(?![\\d.])`));
  return m ? toMm(Number(m[1]), m[2]) : undefined;
}

const WORDS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8 };
function countOf(t: string, noun: string): number | undefined {
  // `noun` puede traer alternativas ("cajones|cajon"): se agrupan para que el número aplique a todas.
  if (new RegExp(`sin (?:${noun})`).test(t)) return 0;
  const m = t.match(new RegExp(`(\\d+|${Object.keys(WORDS).join("|")}) (?:${noun})`));
  if (!m) return undefined;
  return WORDS[m[1]] ?? Number(m[1]);
}

type Anchor = { from: "left" | "right"; distance: number } | { from: "center" } | undefined;
function parseAnchor(t: string): Anchor {
  if (/centrad[ao]|al centro|en el centro|centra(l[ao])?\b/.test(t)) return { from: "center" };
  const m = t.match(new RegExp(`a ${NUM} ?${UNIT} (?:de|desde) (?:la |el )?(?:pared |muro |esquina |lado |borde |extremo )?(izquierd[ao]|derech[ao])`));
  if (m) return { from: m[3].startsWith("izq") ? "left" : "right", distance: toMm(Number(m[1]), m[2]) };
  if (/pegad[ao] a la izquierda|contra la izquierda|en la esquina izquierda|desde la izquierda/.test(t)) return { from: "left", distance: 0 };
  if (/pegad[ao] a la derecha|contra la derecha|en la esquina derecha|desde la derecha/.test(t)) return { from: "right", distance: 0 };
  return undefined;
}

/**
 * Separación del muro: "separado 60 cm", "a 1 m del muro", o "en el centro del cuarto" (entonces "center").
 * "a 2 m de la pared izquierda" no es separación: es la posición a lo largo del muro.
 */
function parseGap(t: string): number | "center" | undefined {
  if (/en (el )?(centro|medio) (del cuarto|de la habitacion|de la sala|de la cocina|del espacio|del salon)|en la mitad del|suelt[oa] en el (centro|medio)|\bisla\b/.test(t)) return "center";
  const m = t.match(new RegExp(`(?:separad[oa]s?|separal[oa]|despegad[oa]|despegal[oa]|suelt[oa])(?: a| de)? ${NUM} ?${UNIT}`)) ?? t.match(new RegExp(`a ${NUM} ?${UNIT} (?:del muro|de la pared)(?! (?:izquierd|derech|de la izq|de la der))`));
  return m ? toMm(Number(m[1]), m[2]) : undefined;
}

const WALL_WORD: Record<string, WallSide> = { norte: "north", sur: "south", este: "east", oriente: "east", oeste: "west", occidente: "west" };
/** "contra el muro sur", "al muro este", "en la pared norte". */
function parseWall(t: string): WallSide | undefined {
  const m = t.match(/(?:muro|pared) (?:del )?(norte|sur|este|oriente|oeste|occidente)/);
  return m ? WALL_WORD[m[1]] : undefined;
}

/** Hacia dónde mira el frente de un mueble apoyado en cada muro. */
const FACES: Record<WallSide, string> = { north: "sur", south: "norte", east: "oeste", west: "este" };

const offsetFor = (anchor: Anchor, len: number, width: number): number =>
  !anchor || anchor.from === "center" ? Math.round((len - width) / 2) : anchor.from === "left" ? anchor.distance : len - anchor.distance - width;

const describeAnchor = (anchor: Anchor, offset: number) => (!anchor || anchor.from === "center" ? `centrada, a ${offset} mm de la izquierda` : `a ${offset} mm de la izquierda`);

const FURNITURE = /gabinete|mueble|armario|closet|cajonera|comoda|estante|estanteria|biblioteca|repisero|alacena|modulo|isla/;
/** Estructura metálica: "mesa de tubo", "estantería metálica", "estructura en acero". */
const METAL = /\b(metal|metalic[oa]|acero|hierro|perfil|perfiles|de tubo|en tubo|tubo cuadrado|tubo de \d|tubo \d)/;
const FRAME_WORD = /\b(mesa|meson|banco|base|estanteria|estante|repisero|estructura|marco|rack)\b/;

/** Opciones de estructura que se pueden leer de una frase. */
function parseFrame(t: string): Partial<FrameOptions> {
  const out: Partial<FrameOptions> = {};
  const side = t.match(/(?:tubo|perfil)(?: cuadrado)?(?: de| en)? (\d{2})(?:\s?x\s?\d{2})?\b/);
  if (side) out.profileId = profileBySide(Number(side[1])).id;
  const levels = countOf(t, "niveles|nivel|pisos|entrepanos?|repisas?");
  if (levels !== undefined) out.levels = levels;
  if (/sin (tapa|cubierta|tablero|madera)|solo (el )?marco|solo (la )?estructura/.test(t)) out.top = false;
  else if (/con (tapa|cubierta|tablero|madera)/.test(t)) out.top = true;
  if (/atornillad|sin soldar|sin soldadura|con tornillos|conectores/.test(t)) out.joint = "bolt";
  else if (/soldad|con soldadura/.test(t)) out.joint = "weld";
  return out;
}

const DELETE = /\b(borra|borrar|borral[ao]|quita|quitar|quital[ao]|elimina|eliminar|eliminal[ao]|saca|sacal[ao])\b/;
const fail = (message: string): CommandResult => ({ ok: false, understood: true, message });
const unknown = (hint: string): CommandResult => ({ ok: false, understood: false, message: `No entendí esa orden. ${hint}` });

/** Radio de esquina: "radio 5 cm", "redondeadas 80 mm", "radio 30". Sin unidad, hasta 20 son centímetros y lo demás milímetros. */
function parseRadius(t: string): number | undefined {
  const m = t.match(new RegExp(`(?:radio|redondead[ao]s?|redondea(?:r|las|los)?(?: las esquinas| los bordes)?)(?: de| a| con)? ?(?:r ?)?${NUM} ?${UNIT}`));
  if (!m) return undefined;
  const n = Number(m[1]);
  return m[2] ? toMm(n, m[2]) : n <= 20 ? Math.round(n * 10) : Math.round(n);
}

/** Alto de zócalo: sin unidad, hasta 20 son centímetros y lo demás milímetros (nadie hace un zócalo de metros). */
function plinthFrom(t: string): number | undefined {
  const bare = t.match(new RegExp(`zocalo(?: de| a)? ${NUM}(?![\\d.])(?! ?(?:mm|cm|m))`));
  if (bare) { const n = Number(bare[1].replace(",", ".")); return n > 20 ? Math.round(n) : Math.round(n * 10); }
  return lengthAfter(t, "zocalo");
}

export function runCommand(world: World, selection: Selection, text: string): CommandResult {
  const t = norm(text);
  if (!t) return unknown("Escribe qué quieres cambiar.");
  try {
    // Dónde está la casa y hacia dónde mira: vale con cualquier cosa seleccionada.
    const site = siteCommand(world, t);
    if (site) return site;
    switch (selection.kind) {
      case "wall": return wallCommand(world, selection, t, true, true);
      case "item": return itemCommand(world, selection, t);
      case "opening": return openingCommand(world, selection, t);
      case "room": return roomCommand(world, selection, t, text);
      case "block": return blockCommand(world, selection, t);
      case "point": return pointCommand(world, selection, t);
      case "world": return worldCommand(world, t, text);
    }
  } catch (e) {
    return fail((e as Error).message);
  }
}

/**
 * `island`: si "cocina con isla" pide la cocina con su isla. Desde la habitación no: ahí la isla es el mueble suelto de siempre.
 * `walls`: si la frase puede correr el muro. Solo cuando el muro está seleccionado de verdad; no cuando la habitación o un punto
 * le pasan una frase de mueble o de cocina.
 */
function wallCommand(world: World, sel: Extract<Selection, { kind: "wall" }>, t: string, island = true, walls = false): CommandResult {
  // Correr el muro: va primero, pero solo con una frase completa de ese tipo, para no robarle frases a otras órdenes.
  const moved = walls ? wallMoveCommand(world, sel, t) : null;
  if (moved) return moved;
  // "puerta de 80 x 205 que abra hacia la cocina": hacia dónde abre y la bisagra se apartan antes, para que "cocina" no pida la cocina.
  const doorAsk = DOOR_LEAD.test(t) && !FURNITURE.test(t) ? doorWords(t) : undefined;
  if (doorAsk?.said) t = doorAsk.rest;
  const room = getRoom(world, sel.roomId);
  const len = wallLength(room, sel.wall);
  const anchor = parseAnchor(t);
  const dims = parseDims(t);
  // "toma para la lavadora" es eléctrica; "punto de lavadora" o "toma de agua" son de servicio.
  const electricWord = ELECTRIC.test(t) && !/toma de (agua|gas)/.test(t);
  // "lavadora" es el aparato; "punto de lavadora" son su agua y su desagüe.
  const appliance = applianceIn(t);
  // "nevera en la cocina" es una nevera y "toma en la cocina" una toma: ahí "cocina" nombra el cuarto, no la orden.
  const kitchen = kitchenWord(t);
  if (appliance && !electricWord && !/\bpuntos? de\b|toma de (agua|gas)/.test(t) && !kitchen && !DELETE.test(t) && !FURNITURE.test(t) && !(METAL.test(t) && FRAME_WORD.test(t))) return createAppliance(world, sel, t, appliance);
  if (SERVICE.test(t) && !electricWord && !DELETE.test(t) && !FURNITURE.test(t) && !kitchen) return createServicePoints(world, sel, t);
  if (ELECTRIC.test(t) && !DELETE.test(t) && !kitchen) return createWallPoints(world, sel, t);
  const gapWanted = parseGap(t);
  const where = (gap: number | undefined, offset: number, a: Anchor) => (gap ? `a ${gap} mm del ${WALL_NAMES[sel.wall]} de ${room.name} y a ${offset} mm de su izquierda, mirando al ${FACES[sel.wall]}` : `en el ${WALL_NAMES[sel.wall]}, ${describeAnchor(a, offset)}`);

  if (METAL.test(t) && FRAME_WORD.test(t) && !/closet|armario|cajonera/.test(t)) {
    const shelving = /estanteria|estante|repisero|rack|niveles|nivel/.test(t);
    const def = shelving ? [1000, 2000, 400] : [1200, 750, 600];
    const [width, height, depth] = [dims?.[0] ?? def[0], dims?.[1] ?? def[1], dims?.[2] ?? def[2]];
    const offset = offsetFor(gapWanted === "center" ? { from: "center" } : anchor, len, width);
    const gap = gapWanted === "center" ? Math.max(0, Math.round((roomSpan(room, sel.wall) - depth) / 2)) : gapWanted;
    const frame: FrameOptions = { type: shelving ? "shelving" : "table", ...parseFrame(t), ...(!shelving && /redond/.test(t) ? { cornerRadius: parseRadius(t) ?? 50 } : {}) };
    const item = placeCabinet(world, { roomId: room.id, wall: sel.wall, offset, gap, name: shelving ? "Estantería de tubo" : /banco/.test(t) ? "Banco de tubo" : "Mesa de tubo", params: { width, height, depth }, frame });
    const meta = itemModel(item).meta as { profile: string; steelKg: number };
    return { ok: true, understood: true, select: { kind: "item", itemId: item.id }, message: `${item.name} de ${width} x ${height} x ${depth} mm en ${meta.profile}, ${String(meta.steelKg).replace(".", ",")} kg de acero, ${where(gap, offset, anchor)}.` };
  }

  // Cocina por módulos sobre este muro: "cocina", "cocina de 3 m a 20 cm de la izquierda", "cocina sin altos", "cocina con nevera y lavavajillas", "cocina con isla".
  // La isla se aparta antes que nada: sin ella, "cocina con isla" sería un mueble suelto llamado Isla. Con tres medidas ("cocina con isla de 180 x 90 x 60") lo sigue siendo.
  // El mesón (su material y los calados) se aparta primero: "mesón de granito" o "lavaplatos de 78 x 48" no son el largo, ni un aparato, ni un mueble suelto.
  const counter = kitchenWord(t) ? kitchenCounter(t) : { rest: t };
  const isle = island ? kitchenIsland(counter.rest) : { rest: counter.rest };
  if (isKitchenOrder(isle.rest)) {
    // Las palabras del puente y las de tomas se apartan primero: lo demás de la orden se lee igual con ellas que sin ellas.
    const span = kitchenBridge(isle.rest);
    const { outlets, counted, unread, rest: said0 } = kitchenOutlets(span.rest);
    // "en L" y lo que la acompaña (la esquina y los dos largos) se apartan: lo demás se lee como en la cocina en línea.
    const { corner, main, rest, error } = kitchenCorner(said0, sel.wall);
    if (error) return fail(error);
    const ask = kitchenAsk(rest);
    // El arranque se lee sin los sitios de los aparatos: "nevera pegada a la izquierda" no ancla la cocina.
    const start = parseAnchor(ask.clean);
    // Un "ancho" de nevera que solo puede ser un alto ("nevera de 1,85 m") no se arma: la respuesta enseña cómo decir el alto.
    const tallWidth = ask.appliances.find((a) => a.type === "fridge" && a.height === undefined && a.width !== undefined && a.width >= 1400 && a.width <= 2100)?.width;
    if (tallWidth !== undefined) return fail(`Nevera: el ancho va de 500 a 1000 mm; pediste ${tallWidth}. ¿Es el alto? Di "nevera de ${tallWidth % 10 ? `${tallWidth} mm` : `${tallWidth / 10} cm`} de alto".`);
    const opts: KitchenOptions = { roomId: room.id, wall: sel.wall, from: start && start.from === "left" ? start.distance : undefined, length: main ?? kitchenLength(rest), uppers: !NO_UPPERS.test(rest), appliances: ask.appliances, outlets, bridge: span.bridge, ...(corner ? { corner } : {}), ...(isle.island ? { island: isle.island } : {}), ...(counter.countertop ? { countertop: counter.countertop } : {}), ...(counter.cutouts ? { cutouts: counter.cutouts } : {}) };
    // Una estufa eléctrica nombrada sin el horno no marca dónde se cocina. Si al pedir también el horno su mueble saldría como zona de cocción, la respuesta lo dice. Se ensaya antes de armar, sobre el mundo de ahora.
    const electric = namesElectricStove(rest) && !ask.appliances.some((a) => a.type === "oven" || a.type === "range");
    const hint = electric && (() => { try { const plan = planKitchen(world, { ...opts, island: undefined, appliances: [...ask.appliances, { type: "oven" }] }), trial = [...plan.modules, ...(plan.turn?.modules ?? [])]; return trial.some((m) => m.role === "oven") && !trial.some((m) => m.role === "stove"); } catch { return false; } })();
    const { plan, items } = buildKitchen(world, opts);
    const said = describeKitchen(plan).join(" ") + (ask.others ? ` ${KITCHEN_OTHERS}` : "") + (counted ? ` ${OUTLET_COUNT_NOTE}` : "") + (hint ? ` ${COOK_HINT}` : "");
    // Los muebles van primero: queda seleccionado el primer módulo, como siempre. Si la orden nombró tomas y no se leyeron como pedido, la respuesta enseña cómo pedirlas.
    return { ok: true, understood: true, select: { kind: "item", itemId: items[0].id }, message: unread && !said.includes(KITCHEN_OUTLET_HINT) ? `${said} ${KITCHEN_OUTLET_HINT}` : said };
  }

  if (FURNITURE.test(t)) {
    const word = t.match(FURNITURE)![0];
    const [width, height, depth] = [dims?.[0] ?? lengthAfter(t, "ancho") ?? 800, dims?.[1] ?? lengthAfter(t, "alto|altura") ?? 2000, dims?.[2] ?? lengthAfter(t, "fondo|profundidad|prof") ?? 500];
    const elevation = fromFloor(t) ?? lengthAfter(t, "colgad[ao]|elevad[ao]") ?? 0;
    const offset = offsetFor(gapWanted === "center" ? { from: "center" } : anchor, len, width);
    const doorsWanted = countOf(t, "puertas?") ?? 0, drawersWanted = countOf(t, "cajones|cajon|gavetas?");
    const gap = gapWanted === "center" ? Math.max(0, Math.round((roomSpan(room, sel.wall) - depth - (doorsWanted || drawersWanted ? 18 : 0)) / 2)) : gapWanted;
    const joinery: Joinery = /confirmat/.test(t) ? "confirmat" : /tarugo/.test(t) ? "dowel" : "minifix";
    const item = placeCabinet(world, {
      roomId: room.id, wall: sel.wall, offset, elevation, gap,
      name: word.charAt(0).toUpperCase() + word.slice(1),
      params: {
        width, height, depth, joinery,
        doors: countOf(t, "puertas?") ?? 0,
        shelves: countOf(t, "repisas?|entrepanos?") ?? 0,
        dividers: countOf(t, "divisiones|division|divisores|divisor") ?? 0,
        drawers: countOf(t, "cajones|cajon|gavetas?") ?? (/cajonera|comoda/.test(t) ? Math.max(1, Math.floor((height - 40) / 200)) : 0),
        hangingBar: /\b(barra|tubo|colgar|colgador)\b/.test(t) && !/sin (barra|tubo)/.test(t),
        plinthHeight: plinthFrom(t) ?? 0,
        ...(/cubierta|meson|encimera|redond/.test(t) || /\bisla\b/.test(t) ? { countertop: { ...(/redond/.test(t) ? { cornerRadius: parseRadius(t) ?? 50, roundAll: !!gap } : {}) } } : {}),
      },
    });
    return { ok: true, understood: true, select: { kind: "item", itemId: item.id }, message: `${item.name} de ${width} x ${height} x ${depth} mm ${where(gap, offset, anchor)}${elevation ? `, a ${elevation} mm del piso` : ""}.` };
  }

  const type = /ventana/.test(t) ? "window" : /puerta/.test(t) ? "door" : /\b(paso|vano|abertura|arco)\b/.test(t) ? "pass" : undefined;
  if (type) {
    const def = type === "window" ? [1200, 1200] : type === "door" ? [800, 2050] : [900, 2100];
    const width = dims?.[0] ?? lengthAfter(t, "ancho") ?? (dims ? def[0] : lengthAfter(t, "puerta|ventana|paso|vano") ?? def[0]);
    const height = dims?.[1] ?? lengthAfter(t, "alto|altura") ?? def[1];
    const sill = type === "window" ? lengthAfter(t, "antepecho|alfeizar") ?? fromFloor(t) ?? 1000 : 0;
    const offset = offsetFor(anchor, len, width);
    // Con la puerta: hacia dónde abre y de qué lado va la bisagra, si se dijo ("que abra hacia afuera", "con bisagra a la derecha", "corrediza").
    let side: Pick<Opening, "hinge" | "swing"> = {};
    if (type === "door" && doorAsk?.said) {
      const read = doorSideFrom(world, room, { wall: sel.wall, offset, width }, doorAsk, {});
      if (typeof read === "string") return fail(read);
      side = read;
    }
    const o = addOpening(world, room.id, { wall: sel.wall, type, offset, width, height, sill, ...side });
    const what = type === "window" ? "Ventana" : type === "door" ? "Puerta" : "Paso";
    const how = type === "door" && doorAsk?.said ? ` ${cap(doorSideText(world, room, o))}.${slideNote(room, o)}` : "";
    return { ok: true, understood: true, select: { kind: "opening", roomId: room.id, openingId: o.id }, message: `${what} de ${width} x ${height} mm en el ${WALL_NAMES[sel.wall]}, ${describeAnchor(anchor, offset)}${sill ? `, antepecho ${sill} mm` : ""}.${how}` };
  }

  const thickness = lengthAfter(t, "grosor|espesor");
  if (thickness !== undefined) {
    updateRoom(world, room.id, { wallThickness: { [sel.wall]: thickness } });
    return { ok: true, understood: true, message: `Grosor del ${WALL_NAMES[sel.wall]}: ${thickness} mm.` };
  }
  return unknown('En un muro puedes: "pon una puerta de 80 x 205 a 2 m de la izquierda", "ventana de 120 x 100 centrada, antepecho 100", "armario de 800 x 2000 x 500 a 60 cm de la derecha con 2 puertas y 3 repisas", "closet de 180 x 220 x 60 con 2 divisiones, barra y 3 cajones", "mesa de tubo de 120 x 75 x 60", "estantería metálica de 100 x 200 x 40 con 5 niveles", "grosor 20 cm".');
}

// ---------- Correr un muro ----------

const MOVE_DIR = String.raw`(?: (?:hacia |para |por )?(?:el |al |a la )?(afuera|fuera|adentro|dentro|norte|sur|este|oriente|oeste|occidente))?`;
/** "corre el muro 30 cm hacia afuera", "agranda 30 cm", "empuja el muro 30 cm", "sácalo 30 cm", "achica 20 cm", "mete el muro 20 cm", "corre el muro 10 mm al este". */
const MOVE_WALL = new RegExp(String.raw`^(?:por favor )?(corre|correlo|mueve|muevelo|desplaza|desplazalo|empuja|empujalo|saca|sacalo|agranda|agrandalo|agrandala|amplia|amplialo|ampliala|achica|achicalo|achicala|mete|metelo|encoge|encogelo)(?: ((?:el|este|ese) muro|(?:la|esta|esa) pared|la habitacion|el cuarto))?${MOVE_DIR}(?: unos| en)? ${NUM} ?${UNIT}${MOVE_DIR}$`);
const MOVE_OUT = /^(empuja|saca|agranda|amplia)/, MOVE_IN = /^(achica|mete|encoge)/;
/** Con "la habitación" o "el cuarto" solo se agranda o se achica: "mueve el cuarto 1 m al norte" pide trasladarlo entero, y eso no es correr un muro. */
const RESIZE_VERB = /^(agranda|amplia|achica|encoge)/;
/** "que la habitación mida 4 m de ancho", "que mida 3,2 m de fondo", "que Cocina mida 4 m de ancho". Solo habla de la habitación: "que la puerta mida…" no es esto. */
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const roomSize = (room: { name: string }) => new RegExp(String.raw`^(?:que )?(?:(?:(?:la|el|mi|esta|este) )?(habitacion|cuarto|pieza|recinto|espacio|${escapeRe(norm(room.name))}) )?(?:mida|quede de|quede en|tenga) ${NUM} ?${UNIT} de (ancho|fondo|largo|profundidad)$`);

function wallMoveCommand(world: World, sel: Extract<Selection, { kind: "wall" }>, t: string): CommandResult | null {
  const room = getRoom(world, sel.roomId);
  const done = (delta: number): CommandResult => ({ ok: true, understood: true, select: sel, message: describeWallMove(moveWall(world, room.id, sel.wall, delta)) });
  const size = t.match(roomSize(room));
  // "que la cocina tenga 60 cm de fondo" pide la cocina de muebles, aunque la habitación se llame Cocina: así era antes.
  const byName = !!size?.[1] && !/^(habitacion|cuarto|pieza|recinto|espacio)$/.test(size[1]);
  if (size && !(byName && kitchenWord(t))) {
    const [, , num, unit, dim] = size;
    const target = toMm(Number(num), unit);
    // El largo de un muro es suyo: correrlo no lo cambia. Lo cambian los muros de sus extremos.
    if (dim === "largo") {
      const ends = sel.wall === "north" || sel.wall === "south" ? ["este", "oeste"] : ["norte", "sur"];
      return fail(`El largo del ${WALL_NAMES[sel.wall]} no cambia al correrlo: cambia corriendo el muro ${ends[0]} o el ${ends[1]}. Selecciona uno y di "que mida ${target} mm de ${ends[0] === "este" ? "ancho" : "fondo"}".`);
    }
    const across = dim === "ancho" ? ["east", "west"] : ["north", "south"];
    const label = dim === "ancho" ? "ancho" : "fondo";
    if (!across.includes(sel.wall)) return fail(`El ${label} de ${room.name} se mide de ${label === "ancho" ? "oeste a este" : "norte a sur"}: selecciona el muro ${label === "ancho" ? "este o el oeste" : "norte o el sur"} y dilo otra vez.`);
    const now = label === "ancho" ? room.width : room.depth;
    if (target === now) return { ok: true, understood: true, select: sel, message: `${room.name} ya mide ${now} mm de ${label}.` };
    return done(target - now);
  }
  const m = t.match(MOVE_WALL);
  if (!m) return null;
  if (m[2] && /^(la habitacion|el cuarto)$/.test(m[2]) && !RESIZE_VERB.test(m[1])) return null;
  const amount = toMm(Number(m[4]), m[5]);
  const word = m[3] ?? m[6];
  let sign: number;
  if (word) {
    const side = WALL_WORD[word];
    if (!side) sign = /^(afuera|fuera)$/.test(word) ? 1 : -1;
    else if (side === sel.wall) sign = 1;
    else if (side === OPPOSITE[sel.wall]) sign = -1;
    else return fail(`El ${WALL_NAMES[sel.wall]} solo se corre hacia el ${WALL_NAMES[sel.wall].replace("muro ", "")} (afuera) o hacia el ${WALL_NAMES[OPPOSITE[sel.wall]].replace("muro ", "")} (adentro).`);
  } else if (MOVE_OUT.test(m[1])) sign = 1;
  else if (MOVE_IN.test(m[1])) sign = -1;
  else return fail(`Dime hacia dónde: "corre el muro ${amount % 10 ? `${amount} mm` : `${amount / 10} cm`} hacia afuera" o "hacia adentro".`);
  if (!amount) return fail("Dime cuánto correr el muro: \"corre el muro 30 cm hacia afuera\".");
  return done(sign * amount);
}

function itemCommand(world: World, sel: Extract<Selection, { kind: "item" }>, t: string): CommandResult {
  const item = world.items.find((i) => i.id === sel.itemId);
  if (!item) return fail(`No existe el mueble "${sel.itemId}".`);
  const room = getRoom(world, item.roomId);
  const len = wallLength(room, item.wall);
  const p = item.params;
  const L = firstLength(t);
  // Si con las medidas nuevas un calado del mesón ya no cabe, se quita: la respuesta lo dice, para no cortar ni comprar sin él.
  const cutsBefore = p.countertop;
  const done = (message: string): CommandResult => ({ ok: true, understood: true, select: sel, message: message + droppedCutoutsNote(cutsBefore, item.params.countertop) });

  // "quita la barra" o "quita un cajón" quitan una parte, no el mueble.
  if (DELETE.test(t) && !/repisa|puerta|zocalo|entrepano|barra|tubo|colgador|cajon|gaveta|division|divisor/.test(t)) {
    removeItem(world, item.id);
    return { ok: true, understood: true, select: null, message: `${item.name} quitado.` };
  }

  // Una toma, un interruptor, un punto de agua o de gas y la cocina se piden en el muro: con un mueble seleccionado, "toma a 40 cm de la izquierda" lo movería.
  if ((ELECTRIC.test(t) || /\bpuntos? de\b/.test(t) || asksForKitchen(t)) && !/\b(?:muev|corr[ea]|desplaza|ponl[oa]|ubical[oa]|pegal[oa]|central[oa])/.test(t)) return fail(`Eso va en el muro, no en ${item.name}: haz clic en el ${WALL_NAMES[item.wall]} y escríbelo otra vez.`);

  // Cambiarlo por un electrodoméstico: "cámbialo por un lavavajillas", "pon una nevera aquí"
  const swap = /cambial[oa] por|reemplazal[oa] por|en su lugar|\baqui\b|en este (sitio|lugar|espacio)/.test(t) ? applianceIn(t) : undefined;
  if (swap) {
    const spec = APPLIANCES[swap];
    const snapshot = JSON.stringify(world.items);
    try {
      removeItem(world, item.id);
      const next = placeCabinet(world, { roomId: room.id, wall: item.wall, offset: Math.min(item.offset, len - spec.width), gap: item.gap, params: { width: spec.width, height: spec.height, depth: spec.depth }, appliance: { type: swap } });
      const diff = p.width - spec.width;
      return { ok: true, understood: true, select: { kind: "item", itemId: next.id }, message: `${next.name} de ${spec.width} x ${spec.height} x ${spec.depth} mm donde estaba ${item.name}.${diff > 0 ? ` Sobra un hueco de ${diff} mm a su derecha.` : diff < 0 ? ` Es ${-diff} mm más ancho que lo que había: revisa que no pise al vecino.` : ""}` };
    } catch (e) {
      world.items.splice(0, world.items.length, ...(JSON.parse(snapshot) as typeof world.items));
      throw e;
    }
  }
  // Un electrodoméstico solo se mueve, se mide y se quita: no tiene partes.
  if (item.kind === "appliance" && /puerta|cajon|gaveta|division|divisor|barra|zocalo|repisa|entrepano|minifix|confirmat|tarugo|cubierta|redond|tubo|nivel|tablero/.test(t)) return fail(`${item.name} es un electrodoméstico: no lleva puertas, cajones ni repisas propias. Puedes moverlo, cambiarle las medidas ("ancho 76 cm") o quitarlo.`);

  // Un costado de remate es un solo tablero: se mueve, se le cambia el alto, lleva cubierta o se quita, pero no tiene partes de caja.
  if (p.panelOnly && /puerta|cajon|gaveta|division|divisor|zocalo|repisa|entrepano|\b(barra|tubo|colgar|colgador)\b/.test(t)) return fail(`${item.name} es un solo tablero: no lleva puertas, cajones, repisas, divisiones, barra ni zócalo. Puedes moverlo, cambiarle el alto o quitarlo.`);

  // Estructuras de tubo: perfil, niveles, tablero y tipo de unión. Lo de tablero (puertas, cajones) no aplica.
  if (item.kind === "frame") {
    const fp = parseFrame(t);
    if (Object.keys(fp).length && !/ancho|alto|altura|fondo|profund|muev|corre|pegal|central/.test(t)) {
      updateItem(world, item.id, { frame: fp });
      const meta = itemModel(item).meta as { profile: string; steelKg: number; joint: string };
      return done(`${item.name}: perfil ${meta.profile}${item.frame?.type === "shelving" ? `, ${item.frame.levels ?? 4} niveles` : ""}, ${item.frame?.top === false ? "sin tablero" : "con tablero"}, ${meta.joint === "weld" ? "soldada" : "atornillada"}; ${String(meta.steelKg).replace(".", ",")} kg de acero.`);
    }
    if (/puerta|cajon|gaveta|division|divisor|barra|zocalo|minifix|confirmat|tarugo/.test(t)) return fail(`${item.name} es una estructura de tubo: no lleva puertas, cajones ni divisiones. Puedes cambiar "tubo de 50", "4 niveles", "sin tablero" o "atornillada".`);
  }

  // Divisiones, cajones y barra de colgar
  if (/division|divisor/.test(t)) {
    const n = countOf(t, "divisiones|division|divisores|divisor") ?? 1;
    const dividers = /agrega|anade|suma|\bmas\b/.test(t) ? (p.dividers ?? 0) + n : DELETE.test(t) ? Math.max(0, (p.dividers ?? 0) - n) : n;
    // Si el mueble tenía 2 puertas por cuerpo, se conservan 2 por cuerpo con la nueva cantidad.
    const doors = (p.doors ?? 0) > 2 ? 2 * (dividers + 1) : p.doors;
    updateItem(world, item.id, { params: { dividers, ...(doors !== p.doors ? { doors } : {}) } });
    return done(`${item.name}: ${dividers === 0 ? "sin divisiones" : `${dividers} división(es), ${dividers + 1} cuerpos`}${doors !== p.doors ? `; puertas ajustadas a ${doors}` : ""}.`);
  }
  if (/cajon|gaveta/.test(t)) {
    const n = countOf(t, "cajones|cajon|gavetas?") ?? 1;
    const drawers = /agrega|anade|suma|\bmas\b/.test(t) ? (p.drawers ?? 0) + n : DELETE.test(t) ? Math.max(0, (p.drawers ?? 0) - n) : n;
    const drawerHeight = lengthAfter(t, "de alto|alto|altura");
    updateItem(world, item.id, { params: { drawers, ...(drawerHeight ? { drawerHeight } : {}) } });
    return done(`${item.name}: ${drawers === 0 ? "sin cajones" : `${drawers} cajón(es) de ${item.params.drawerHeight ?? 200} mm`}.`);
  }
  if (/\b(barra|tubo|colgar|colgador)\b/.test(t)) {
    const hangingBar = !(DELETE.test(t) || /sin (barra|tubo)/.test(t));
    updateItem(world, item.id, { params: { hangingBar } });
    return done(`${item.name}: ${hangingBar ? "con barra de colgar y maletero" : "sin barra de colgar"}.`);
  }

  // Repisas y puertas
  if (/repisa|entrepano/.test(t)) {
    const n = countOf(t, "repisas?|entrepanos?") ?? 1;
    const shelves = /agrega|anade|pon|suma|\bmas\b/.test(t) ? (p.shelves ?? 0) + n : DELETE.test(t) ? Math.max(0, (p.shelves ?? 0) - n) : n;
    updateItem(world, item.id, { params: { shelves } });
    return done(`${item.name}: ${shelves} repisa(s).`);
  }
  if (/puerta/.test(t)) {
    const n = countOf(t, "puertas?");
    const doors = DELETE.test(t) && n === undefined ? 0 : n ?? 1;
    updateItem(world, item.id, { params: { doors } });
    return done(`${item.name}: ${doors === 0 ? "sin puertas" : `${doors} puerta(s)`}.`);
  }
  if (/zocalo/.test(t)) {
    // Un zócalo mide 5 a 15 cm: un número suelto mayor de 20 se toma en milímetros.
    const bare = t.match(new RegExp(`zocalo(?: de| a)? ${NUM}(?![\\d.])(?! ?(?:mm|cm|m))`));
    const plinthHeight = /sin zocalo/.test(t) || DELETE.test(t) ? 0 : bare ? (Number(bare[1]) > 20 ? Math.round(Number(bare[1])) : Math.round(Number(bare[1]) * 10)) : L ?? 80;
    updateItem(world, item.id, { params: { plinthHeight } });
    return done(`${item.name}: ${plinthHeight ? `zócalo de ${plinthHeight} mm` : "sin zócalo"}.`);
  }
  if (/sin tornillos|tornillos ocultos|minifix/.test(t)) { updateItem(world, item.id, { params: { joinery: "minifix" } }); return done(`${item.name}: unión minifix, sin tornillos a la vista.`); }
  if (/confirmat/.test(t)) { updateItem(world, item.id, { params: { joinery: "confirmat" } }); return done(`${item.name}: unión confirmat.`); }
  if (/tarugo/.test(t)) { updateItem(world, item.id, { params: { joinery: "dowel" } }); return done(`${item.name}: unión con tarugos.`); }

  // Material del mesón: "mesón de granito", "cubierta de cuarzo", "mesón de melamina". Cambia el de todos los muebles que comparten ese mesón.
  const counterMat = item.kind === "cabinet" ? t.match(COUNTER_MATERIAL) ?? (p.countertop || p.underCountertop ? t.match(COUNTER_SWITCH) : null) : null;
  if (counterMat && (p.countertop || p.underCountertop)) return counterMaterialCommand(world, item, MATERIAL_WORD[counterMat[1]], sel);

  // Cubierta y esquinas redondeadas: "ponle cubierta", "esquinas redondeadas", "radio 8 cm", "esquinas rectas"
  if (/redond|\bradio\b|esquinas (rectas|vivas|cuadradas)|cubierta|meson|encimera|\bvuel[oa]\b/.test(t) && !/tablero/.test(t)) {
    const straight = /esquinas (rectas|vivas|cuadradas)|sin redond/.test(t);
    const rounds = /redond|\bradio\b/.test(t) && !straight;
    const radius = rounds ? parseRadius(t) ?? 50 : undefined;
    const allFour = /4 esquinas|cuatro esquinas|todas/.test(t) ? true : /del frente|de adelante|dos esquinas|2 esquinas/.test(t) ? false : undefined;
    if (item.kind === "frame") {
      if (item.frame?.type === "shelving") return fail("Solo la cubierta de una mesa se redondea; los entrepaños de una estantería van entre parales.");
      if (item.frame?.top === false) return fail(`${item.name} no tiene cubierta. Dile primero "con tablero".`);
      if (!rounds && !straight) return fail(`${item.name} ya lleva cubierta. Puedes decir "esquinas redondeadas" o "radio 8 cm".`);
      updateItem(world, item.id, { frame: { cornerRadius: radius } });
      return done(radius ? `${item.name}: cubierta con las 4 esquinas redondeadas a R${radius} mm. El despiece trae la plantilla a tamaño real.` : `${item.name}: cubierta con esquinas rectas.`);
    }
    if (/sin (cubierta|meson|encimera)|quita la (cubierta|encimera)|quita el meson/.test(t)) { updateItem(world, item.id, { params: { countertop: undefined } }); return done(`${item.name}: sin cubierta.`); }
    const prev = p.countertop ?? {};
    const overhang = lengthAfter(t, "vuelo|vuela|sobresal[a-z]*") ?? prev.overhang;
    // El material, los calados y las uniones siguen como estaban: el vuelo y las esquinas no los cambian. "ponle cubierta de granito" la pone de granito.
    const material = counterMat ? MATERIAL_WORD[counterMat[1]] : prev.material;
    const next = {
      ...(material && material !== "melamine" ? { material } : {}),
      ...(overhang !== undefined ? { overhang } : {}),
      ...(straight ? {} : radius ? { cornerRadius: radius } : prev.cornerRadius ? { cornerRadius: prev.cornerRadius } : {}),
      ...((straight ? false : (radius ?? prev.cornerRadius)) ? { roundAll: allFour ?? prev.roundAll ?? !!item.gap } : {}),
      ...(prev.cutouts ? { cutouts: prev.cutouts } : {}),
      ...(prev.joints && material === prev.material ? { joints: prev.joints } : {}),
    };
    updateItem(world, item.id, { params: { countertop: next } });
    const c = item.params.countertop!;
    if (c.material && c.material !== "melamine") return done(`${item.name}: cubierta ${countertopWords(c.material, true)}, de ${COUNTERTOPS[c.material].thickness} mm, que vuela ${c.overhang ?? 20} mm al frente${c.cornerRadius ? `, con ${c.roundAll ? "las 4 esquinas" : "las 2 esquinas del frente"} redondeadas a R${c.cornerRadius} mm` : straight ? ", con esquinas rectas" : ""}. Se compra por metro y la corta la tienda. La altura total sigue en ${item.params.height} mm.`);
    return done(`${item.name}: cubierta que vuela ${c.overhang ?? 20} mm al frente${c.cornerRadius ? `, con ${c.roundAll ? "las 4 esquinas" : "las 2 esquinas del frente"} redondeadas a R${c.cornerRadius} mm. El despiece trae la plantilla a tamaño real` : ", con esquinas rectas"}. La altura total sigue en ${item.params.height} mm.`);
  }

  // Girar sin moverlo de sitio: "gíralo", "gíralo a la izquierda", "dale media vuelta"
  if (/\b(gira|giral[oa]|rota|rotal[oa]|voltea|volteal[oa])\b|media vuelta/.test(t)) {
    const turns = /media vuelta|180/.test(t) ? 2 : /izquierda|270/.test(t) ? 3 : 1;
    rotateItem(world, item.id, turns);
    return done(`${item.name}: girado, ahora mira al ${FACES[item.wall]}. Queda ${item.gap ? `a ${item.gap} mm del ${WALL_NAMES[item.wall]}` : `contra el ${WALL_NAMES[item.wall]}`}, de ${item.offset} a ${item.offset + p.width} mm.`);
  }
  const span = roomSpan(room, item.wall), front = frontDepth(p), gapNow = item.gap ?? 0;
  // Pasarlo a otro muro: "pásalo al muro este", "contra la pared sur a 50 cm de la izquierda"
  const toWall = parseWall(t);
  if (toWall && toWall !== item.wall) {
    const a = parseAnchor(t), g = parseGap(t);
    const offset = offsetFor(a, wallLength(room, toWall), p.width);
    updateItem(world, item.id, { wall: toWall, offset, gap: typeof g === "number" ? g : 0 });
    return done(`${item.name}: ahora ${item.gap ? `a ${item.gap} mm del` : "contra el"} ${WALL_NAMES[toWall]}, de ${offset} a ${offset + p.width} mm, mirando al ${FACES[toWall]}.`);
  }
  // Separación del muro: en el centro del cuarto, a una distancia, más lejos, más cerca o pegado
  const gapWanted = parseGap(t);
  if (gapWanted === "center") {
    const offset = Math.round((len - p.width) / 2), gap = Math.max(0, Math.round((span - front) / 2));
    updateItem(world, item.id, { offset, gap });
    return done(`${item.name}: en el centro de ${room.name}, a ${gap} mm del ${WALL_NAMES[item.wall]} y a ${offset} mm de su izquierda.`);
  }
  const sideways = /izquierda|derecha/.test(t);
  let gap: number | undefined;
  if (typeof gapWanted === "number") gap = gapWanted;
  else if (!sideways && /pegal[oa]|arrimal[oa]|contra (el muro|la pared)|al muro|a la pared/.test(t)) gap = 0;
  else if (L !== undefined && !sideways && /alejal[oa]|aleja\b|hacia (adelante|el frente|delante)|al frente|adelantal[oa]/.test(t)) gap = gapNow + L;
  else if (L !== undefined && !sideways && /acercal[oa]|acerca\b|hacia atras|atrasal[oa]/.test(t)) gap = Math.max(0, gapNow - L);
  if (gap !== undefined) {
    updateItem(world, item.id, { gap });
    return done(gap ? `${item.name}: ahora a ${gap} mm del ${WALL_NAMES[item.wall]}. Quedan ${span - gap - front} mm hasta el muro de enfrente.` : `${item.name}: pegado al ${WALL_NAMES[item.wall]}.`);
  }

  // Posición a lo largo del muro
  const anchor = parseAnchor(t);
  if (/muev|corre|desplaza|ponl[oa]|ubical[oa]|pegal[oa]|central[oa]|centra\b/.test(t) || (anchor && !/ancho|alto|fondo|profund/.test(t))) {
    let offset: number | undefined;
    if (anchor) offset = offsetFor(anchor, len, p.width);
    else if (/pegal[oa].*izquierda/.test(t)) offset = 0;
    else if (/pegal[oa].*derecha/.test(t)) offset = len - p.width;
    else if (L !== undefined && /derecha/.test(t)) offset = item.offset + L;
    else if (L !== undefined && /izquierda/.test(t)) offset = item.offset - L;
    if (offset !== undefined) {
      updateItem(world, item.id, { offset });
      return done(`${item.name}: ahora de ${offset} a ${offset + p.width} mm en el ${WALL_NAMES[item.wall]}.`);
    }
  }

  // Altura sobre el piso
  if (/al piso|en el piso|apoyal[oa]/.test(t)) { updateItem(world, item.id, { elevation: 0 }); return done(`${item.name}: apoyado en el piso.`); }
  const floorDist = fromFloor(t);
  if (floorDist !== undefined) { updateItem(world, item.id, { elevation: floorDist }); return done(`${item.name}: a ${floorDist} mm del piso.`); }
  if (L !== undefined && /\bsub[ei]|levanta|eleva/.test(t) && !/altura|alto/.test(t)) { updateItem(world, item.id, { elevation: item.elevation + L }); return done(`${item.name}: a ${item.elevation} mm del piso.`); }
  if (L !== undefined && /\bbaja(l[oa])?\b/.test(t) && !/altura|alto/.test(t)) { updateItem(world, item.id, { elevation: Math.max(0, item.elevation - L) }); return done(`${item.name}: a ${item.elevation} mm del piso.`); }

  // Medidas: relativas ("más ancho 10 cm", "ensancha") o absolutas ("ancho 900")
  if (L !== undefined) {
    const dim = /ensanch|ancho|angost|estrech/.test(t) ? "width" : /alto|altura|baj[oa]\b|alarga/.test(t) ? "height" : /fondo|profund/.test(t) ? "depth" : undefined;
    if (dim) {
      const label = { width: "ancho", height: "alto", depth: "fondo" }[dim];
      const grow = /ensanch|agrand|alarga|aumenta|\bmas (ancho|alto|profundo|fondo|hondo)/.test(t);
      const shrink = /angost|estrech|reduce|achica|disminuy|\bmas (angosto|estrecho|bajo|corto)|menos (ancho|alto|fondo|profundo)/.test(t);
      const value = grow ? p[dim] + L : shrink ? p[dim] - L : L;
      updateItem(world, item.id, { params: { [dim]: value } });
      return done(`${item.name}: ${label} ${value} mm${grow || shrink ? ` (antes ${grow ? value - L : value + L})` : ""}.`);
    }
  }
  return unknown('En un mueble puedes: "ensancha 10 cm", "alto 1800", "muévelo 30 cm a la derecha", "pégalo a la izquierda", "agrega una repisa", "2 divisiones", "3 cajones", "con barra de colgar", "2 puertas", "sin tornillos a la vista", "quítalo".');
}

// ---------- Lugar y orientación de la casa, para el estudio de sol ----------

const COMPASS_DEG: Record<string, number> = { norte: 0, noreste: 45, nororiente: 45, este: 90, oriente: 90, sureste: 135, suroriente: 135, sur: 180, suroeste: 225, suroccidente: 225, oeste: 270, occidente: 270, noroeste: 315, noroccidente: 315 };

function siteCommand(world: World, t: string): CommandResult | null {
  const done = (message: string): CommandResult => ({ ok: true, understood: true, message });
  const coords = t.match(/latitud (-?\d+(?:\.\d+)?).*longitud (-?\d+(?:\.\d+)?)/);
  if (coords) {
    const s = setSite(world, { latitude: Number(coords[1]), longitude: Number(coords[2]) });
    return done(`Lugar: latitud ${s.latitude}, longitud ${s.longitude}, hora UTC${s.utcOffset >= 0 ? "+" : ""}${s.utcOffset}. Ya puedes pedir "sol a las 3 pm".`);
  }
  const facing = t.match(/(?:muro|pared) norte (?:mira|da|apunta|queda)(?: hacia)? (?:al|el|a el)? ?(noreste|nororiente|noroeste|noroccidente|sureste|suroriente|suroeste|suroccidente|norte|sur|este|oriente|oeste|occidente)\b/) ?? null;
  const turned = t.match(/norte (?:real )?(?:a|girado|rotado) (\d+(?:\.\d+)?) ?(?:grados|°)/);
  if (facing || turned) {
    if (!world.site) return fail('Primero dime dónde está la casa: "estamos en Bogotá".');
    const s = setSite(world, { north: facing ? COMPASS_DEG[facing[1]] : Number(turned![1]) });
    return done(`Orientación: el muro norte del modelo mira al ${compassName(s.north)} (${s.north}°). El muro este mira al ${compassName(s.north + 90)}, el sur al ${compassName(s.north + 180)} y el oeste al ${compassName(s.north + 270)}.`);
  }
  if (/\b(estamos en|estoy en|vivo en|ubicacion|la casa queda en|la casa esta en|queda en)\b/.test(t)) {
    const s = setSite(world, { place: t });
    return done(`Lugar: ${s.place} (latitud ${s.latitude}, longitud ${s.longitude}). Supongo que el muro norte del modelo mira al ${compassName(s.north)}; si no, dilo: "el muro norte mira al este". Ya puedes pedir "sol a las 3 pm".`);
  }
  return null;
}

// ---------- Electricidad: tomas, interruptores, datos y luces ----------

const ELECTRIC = /\b(tomas?|tomacorrientes?|enchufes?|interruptor|interruptores|suiche|suiches|switch|apagador|punto de red|punto de datos|puntos de red)\b/;
const LIGHT = /\b(luz|luces|lampara|lamparas|bombillos?|plafon|plafones|roseta|rosetas|focos?)\b/;
const mmText = (n: number) => `${n} mm`;

function createWallPoints(world: World, sel: Extract<Selection, { kind: "wall" }>, t: string): CommandResult {
  const room = getRoom(world, sel.roomId);
  const len = wallLength(room, sel.wall);
  const kind = /interruptor|suiche|switch|apagador/.test(t) ? "switch" : /\b(red|datos|tv|television|internet|antena)\b/.test(t) ? "data" : "outlet";
  const counter = /meson|lavamanos|lavaplatos|encimera|sobre el mueble/.test(t);
  const height = fromFloor(t) ?? lengthAfter(t, "altura|alto") ?? (kind === "outlet" && counter ? POINT_HEIGHT.counter : undefined);
  const gfci = kind === "outlet" && (/gfci|humeda|proteccion/.test(t) || counter) ? true : undefined;
  const name = kind === "switch" ? "Interruptor" : kind === "data" ? (/tv|television|antena/.test(t) ? "Toma de TV" : "Punto de datos") : counter ? "Toma de mesón" : "Toma";
  const anchor = parseAnchor(t);
  const n = countOf(t, "tomas?|tomacorrientes?|enchufes?|interruptores|interruptor|suiches?|puntos?") ?? 1;
  const offsets: number[] = [];
  const door = room.openings.find((o) => o.wall === sel.wall && o.type !== "window");
  if (anchor) offsets.push(offsetFor(anchor, len, 0));
  else if (kind === "switch" && door) {
    // Un interruptor va junto a la puerta, del lado donde haya muro: a 15 cm del vano.
    const right = door.offset + door.width + 150, left = door.offset - 150;
    offsets.push(right <= len - 50 ? right : left);
  } else for (let i = 0; i < n; i++) offsets.push(Math.round((len * (2 * i + 1)) / (2 * n)));
  const before = JSON.stringify(room.points ?? null);
  try {
    const made = offsets.map((offset) => addPoint(world, room.id, { kind, name, wall: sel.wall, offset, height, gfci }));
    const p = made[made.length - 1];
    const note = kind === "switch" && door && !anchor ? " Va junto a la puerta, a 15 cm del vano." : p.gfci && !gfci ? ` ${room.name} es zona húmeda: sale con protección de falla a tierra (GFCI).` : "";
    return { ok: true, understood: true, select: { kind: "point", roomId: room.id, pointId: p.id }, message: `${made.length > 1 ? `${made.length} × ${name}` : name} en el ${WALL_NAMES[sel.wall]}, a ${made.map((m) => m.offset).join(", ")} mm de la izquierda y ${mmText(p.height!)} del piso.${note}` };
  } catch (e) {
    // Si uno de varios no cabe, no queda ninguno a medias.
    const prev = JSON.parse(before) as typeof room.points | null;
    if (prev) room.points = prev; else delete room.points;
    throw e;
  }
}

/** Electrodomésticos por su nombre de todos los días. */
const APPLIANCE_WORD: [RegExp, string][] = [[/nevera|refrigerador|nevecon|frigorifico/, "fridge"], [/lavavajillas?|lavaplatos electrico/, "dishwasher"], [/lavadora/, "washer"], [/secadora/, "dryer"], [/microondas/, "microwave"], [/horno/, "oven"], [/estufa|fogon/, "range"]];
const applianceIn = (t: string): string | undefined => APPLIANCE_WORD.find(([re]) => re.test(t))?.[1];

// ---------- La orden "cocina": cuándo es la orden y qué electrodomésticos pide ----------

/** "en la cocina" o "para mi cocina" nombran el cuarto y "cajonera de cocina" un mueble: ahí "cocina" no es la orden. */
const ROOM_KITCHEN = /\b(?:en|de|para) (?:la|mi|esta|nuestra) cocina\b|\bcajonera de cocina\b/g;
/** "sin altos", "sin muebles altos", "sin alacenas", "sin gabinetes superiores", "solo bajos". */
const NO_UPPERS = /\b(?:sin|ni) (?:los |las )?(?:(?:muebles |gabinetes |modulos |alacenas )?(?:alt[oa]s|superiores|aere[oa]s|de arriba)|alacenas?)\b|\bsol(?:o|amente) (?:con )?(?:los )?(?:muebles |gabinetes |modulos )?(?:bajos|inferiores|de abajo)\b/;
/** Después de "cocina", sus partes no son muebles sueltos: "cocina con gabinetes altos y bajos", "cocina por módulos", "cocina con alacenas". */
const KITCHEN_PART = /\b(?:muebles|gabinetes|modulos|alacenas?|cajoneras?)\b/g;
/** "toma de cocina", "2 tomas de cocina", "interruptor de cocina", "enchufe para cocina", "toma con protección de cocina": el punto va antes y "cocina" solo dice de dónde es. */
const POINT_OF_KITCHEN = new RegExp(String.raw`${ELECTRIC.source}(?: con (?:proteccion|gfci|tierra|polo a tierra))?(?: (?!(?:y|o|con|sin|ni|cocina)\b)[a-z0-9.]+){0,3}? (?:de|para) cocina\b`, "g");
/** Dónde está "cocina" como orden; -1 si solo nombra el cuarto, si solo dice de dónde es un punto eléctrico o si no está. */
const kitchenAt = (t: string) => t.replace(ROOM_KITCHEN, (m) => " ".repeat(m.length)).replace(POINT_OF_KITCHEN, (m) => " ".repeat(m.length)).search(/\bcocina\b/);
const kitchenWord = (t: string) => kitchenAt(t) >= 0;
/** Lo que puede ir antes de "cocina" cuando la frase arranca pidiéndola: "pon una", "hazme la", "quiero armar una", "¿puedes armar una". */
const KITCHEN_LEAD = /^(?:[¿¡]?(?:por favor|quiero|quisiera|necesito|me gustaria|me|puedes|podrias|pon|ponme|pones|poner|haz|hazme|haces|hacer|arma|armame|armas|armar|crea|crear|agrega|agregar|anade|anadir|dibuja|dibujar|disena|disenar|genera|generar|instala|instalar|monta|montar|coloca|colocar|una?|la|mi|otra|nueva|aqui|y)[,.]? |, )*$/;
/** El mueble puente de la nevera: "puente", "mueble puente", "el puente sobre la nevera", "puentes". */
const BRIDGE_NOUN = String.raw`(?:(?:mueble|gabinete|modulo) )?puentes?\b(?: (?:sobre|encima de|arriba de|de|para) (?:la |el )?(?:nevera|refrigeradora?|nevecon|frigorifico)\b)?`;
const BRIDGE_WORDS = new RegExp(BRIDGE_NOUN, "g");
/** La frase pide armar la cocina: nombra "cocina" y no quita nada ni pide un mueble suelto ("mueble de cocina", "cocina con isla", "cocina con alacena de 80 x 200 x 40"). */
function isKitchenOrder(t: string): boolean {
  const s = t.replace(NO_UPPERS, ""), at = kitchenAt(s);
  if (at < 0 || DELETE.test(t)) return false;
  // Después de "cocina", "mueble puente" es el de la nevera, no un mueble suelto.
  const tail = s.slice(at).replace(BRIDGE_WORDS, "");
  return !FURNITURE.test(s.slice(0, at) + (parseDims(t) ? tail : tail.replace(KITCHEN_PART, "")));
}
/** La frase arranca pidiendo la cocina. Con un muro seleccionado no hace falta; con otra cosa seleccionada distingue la orden de una frase que solo nombra el cuarto ("tomas de cocina", "agranda la cocina"). */
const asksForKitchen = (t: string) => isKitchenOrder(t) && KITCHEN_LEAD.test(t.slice(0, kitchenAt(t)));
/** Largo pedido: el número pegado a "cocina", con "de", con "en" o sin nada. En "cocina a 20 cm de la izquierda" el número es el arranque, y en "cocina de 60 cm de fondo" no es un largo. Con "en" hace falta la unidad: "cocina en 3 metros" sí, "cocina en 2 muros" no. */
function kitchenLength(t: string): number | undefined {
  const m = t.match(new RegExp(String.raw`\bcocina(?: lineal| recta| integral)?(?: de| en(?= [\d.]+ ?(?:mm|milimetros?|cm|centimetros?|metros?|mts?|m)\b))? ${NUM}(?!\.?\d) ?${UNIT}\b(.*)`));
  return m && !/^ ?de (?:fondo|profundidad|alto|altura)\b/.test(m[3]) ? toMm(Number(m[1]), m[2]) : undefined;
}
/** La cocina en L, justo después de "cocina": "en L", "en ele", "en forma de L", "esquinera". */
const KITCHEN_CORNER = /^cocina (?:en (?:forma de )?(?:l|ele)|esquinera)\b/;
/** "en L" más adelante en la orden de cocina: "cocina de 3 m en L", "cocina con nevera en L". */
const CORNER_LATER = / en (?:forma de )?(?:l|ele)\b/;
/** La esquina de la L: "hacia la derecha", "a la izquierda", "girando a la derecha"; o el muro de giro, "hacia el oeste", "girando al muro este". "hacia este muro" no es un muro. */
const CORNER_SIDE = /^,? (?:(?:girando|doblando|volteando|que gira|que dobla) )?(?:(?:hacia|a) la (derecha|izquierda)\b|(?:hacia|al|a)(?: el| la)? (?:(?:muro|pared) (?:del? )?)?(norte|sur|este|oriente|oeste|occidente)\b(?! (?:muro|pared|lado)\b))/;
/**
 * Los largos de la L, contando la esquina: "de 3 m y 2 m", "de 3 x 2 m", "de 3 y 2 m", "de 3 m y de 2 m", "de 3 m de largo y 2 m". Uno solo es el del muro seleccionado.
 * El segundo número va con su unidad o al final de esa parte. "de 60 cm de fondo" no es un largo, como en la cocina en línea.
 */
const CORNER_LENGTHS = new RegExp(String.raw`^,? de ${NUM}(?!\.?\d) ?${UNIT}(?: de largo)?(?: ?(?:y|x|por) ?(?:de )?${NUM}(?!\.?\d) ?${UNIT}(?: de largo)?(?=$|[,.;]| (?:hacia|a la|al|girando|doblando|volteando|que|con|sin|y|pero)\b))?(?=$|[ ,.;])`);
const NOT_LENGTH = /^ ?(?:de )?(?:fondo|profundidad|alto|altura)\b/;
/** Lo que se puede decir del muro vecino, mirando el seleccionado desde dentro: a la derecha el siguiente en el sentido del reloj, a la izquierda el anterior. */
const NEXT_WALL: Record<WallSide, WallSide> = { north: "east", east: "south", south: "west", west: "north" };
const PREV_WALL: Record<WallSide, WallSide> = { north: "west", west: "south", south: "east", east: "north" };
/**
 * Si la orden de cocina la pide en L: la esquina, el largo del muro de giro, el del muro seleccionado y la frase sin esas palabras, para leer lo demás como siempre.
 * Con `wall`, un muro nombrado como giro se vuelve el lado; si no es vecino de `wall`, `error` lo explica.
 */
function kitchenCorner(t: string, wall?: WallSide): { corner?: KitchenCornerOption; main?: number; rest: string; error?: string } {
  const at = kitchenAt(t);
  if (at < 0) return { rest: t };
  const head = t.slice(at).match(KITCHEN_CORNER), later = head ? null : t.slice(at).match(CORNER_LATER);
  if (!head && !later) return { rest: t };
  // Lo que va antes de "en L" se lee como siempre: "cocina de 3 m en L" pide 3 m en el muro seleccionado.
  const [lead, start] = head ? [`${t.slice(0, at)}cocina`, at + head[0].length] : [t.slice(0, at + later!.index!), at + later!.index! + later![0].length];
  let tail = t.slice(start), side: KitchenCornerOption["side"], main: number | undefined, turn: number | undefined, read = true, error: string | undefined;
  while (read) {
    read = false;
    const s = side === undefined ? tail.match(CORNER_SIDE) : null;
    if (s) {
      if (s[1]) side = s[1] === "derecha" ? "right" : "left";
      else if (wall) {
        const named = WALL_WORD[s[2]];
        if (named === NEXT_WALL[wall]) side = "right";
        else if (named === PREV_WALL[wall]) side = "left";
        else error ??= `La cocina en L gira hacia un muro vecino del ${WALL_NAMES[wall]}: el ${WALL_NAMES[NEXT_WALL[wall]].replace("muro ", "")}, a la derecha, o el ${WALL_NAMES[PREV_WALL[wall]].replace("muro ", "")}, a la izquierda.`;
      }
      tail = tail.slice(s[0].length); read = true; continue;
    }
    const l = main === undefined ? tail.match(CORNER_LENGTHS) : null;
    if (l && !NOT_LENGTH.test(tail.slice(l[0].length))) {
      const unit = l[2] ?? l[4];
      main = toMm(Number(l[1]), unit);
      if (l[3] !== undefined) turn = toMm(Number(l[3]), l[4] ?? unit);
      tail = tail.slice(l[0].length); read = true;
    }
  }
  return { corner: { ...(side ? { side } : {}), ...(turn !== undefined ? { length: turn } : {}) }, main, rest: `${lead}${tail}`.replace(/\s+/g, " ").trim(), ...(error ? { error } : {}) };
}
/** La frase sin las palabras de la cocina en L, para lo que se responde con otra cosa seleccionada. */
const withoutCorner = (t: string) => kitchenCorner(t).rest;
const KITCHEN_OTHERS = "La cocina solo acomoda nevera, lavavajillas, horno y estufa de piso. Lo demás se pone aparte: clic en el muro y escribe su nombre.";

/** Las tomas, dichas en plural: "tomas", "tomas eléctricas", "tomacorrientes", "enchufes", "puntos eléctricos". "tomas de agua" son otra cosa, y "toma" a secas puede ser el verbo ("toma todo el muro"). */
const OUTLET_NOUN = String.raw`(?:tomas(?! de (?:agua|gas)\b)(?: electricas| de corriente)?|tomacorrientes?|enchufes?|puntos? electricos?)\b`;
/** Una cantidad delante de las tomas: "2 tomas", "dos enchufes", "un par de tomas". Se lee como "con tomas": cuántas van lo pone la regla, y la respuesta lo dice. */
const OUTLET_COUNT = String.raw`(?:\d+|dos|tres|cuatro|cinco|seis|siete|ocho|un par de)`;
const OUTLET_DET = String.raw`(?: (?:sus|las|los|unas|unos|algunas|algunos|todas las|todas sus|todos los|todos sus|varias|varios|muchas|muchos|bastantes|suficientes|${OUTLET_COUNT}))?`;
/**
 * Lo que puede seguir a las tomas sin ser otro pedido. Lo que las describe: "dobles", "de 110", "de 20 amperios" (un número con voltios o amperios, o un voltaje de costumbre sin unidad).
 * Y para quién son: "que necesite", "para los electrodomésticos".
 */
const OUTLET_TAIL = String.raw`(?: (?:dobles?|sencillas?|triples?|gfci|polarizadas?))*(?: (?:de |a )?\d+(?:\.\d+)? ?(?:v|voltios?|amp|amperios?)\b| (?:de|a) (?:110|115|120|127|208|220|240)\b(?! ?(?:mm|cm|m|metros?)\b))*(?: (?:para|de) (?:los |sus |todos los )?(?:aparatos|electrodomesticos)\b)?(?: que (?:necesite[ns]?|hagan? falta|falten?|pidan?|requieran?|lleven?)\b)?`;
/**
 * La cocina pedida con sus tomas: "con tomas", "y tomas", "y con sus tomas", "y las tomas que necesite", "más enchufes", "ponle las tomas", "con 2 tomas", "que tenga tomas", "y también tomas", "no olvides las tomas".
 * Hace falta ese arranque delante, o ir en medio de una lista: "con nevera, tomas y horno".
 */
const KITCHEN_OUTLETS = new RegExp(String.raw`(?:,? ?\b(?:y|mas|con|incluye|incluyendo|pon|ponle|ponme|agrega|agregale|instala|que (?:tenga|lleve|incluya|traiga)|no (?:te )?olvides(?: de)?|sin olvidar|que no falten?)(?: (?:tambien|ademas))?(?: con)?|,(?=${OUTLET_DET} ${OUTLET_NOUN}${OUTLET_TAIL} ?(?:,| y\b|$)))${OUTLET_DET} ${OUTLET_NOUN}${OUTLET_TAIL}`, "g");
/** Y negadas: "sin tomas", "ni tomas", "pero sin enchufes", "no pongas tomas", "nada de tomas". */
const KITCHEN_NO_OUTLETS = new RegExp(String.raw`(?:,? pero|,| y)? ?\b(?:sin(?: poner| incluir| nada de)?|ni(?: con)?|nada de|no(?: (?:me|le|les))?(?: (?:pongas|pongan|poner|quiero|incluyas|incluir|necesito|necesita|hacen? falta|agregues|instales))?)${OUTLET_DET} ${OUTLET_NOUN}${OUTLET_TAIL}`, "g");
/** Negadas o dejadas para después con lo que va detrás, como "pero nevera no": "y tomas no", "las tomas todavía no", "y tomas tampoco", "las tomas las pongo yo", "las tomas después". */
const KITCHEN_OUTLETS_LATER = new RegExp(String.raw`(?:,? ?\b(?:pero|y|con|mas)|,)?${OUTLET_DET} ${OUTLET_NOUN}${OUTLET_TAIL}(?:(?: todavia| aun| por ahora)? (?:no|tampoco)| (?:las|los) (?:pongo|pondre|instalo|instalare|agrego) yo(?: (?:despues|luego|mas tarde|mas adelante))?| (?:despues|luego|mas tarde|mas adelante))(?= ?(?:$|[,.;]))`, "g");
/** Una mención de tomas que no es pedido ni negación: "tomas incluidas", "con su toma", "con una toma". Después de "y", "toma todo el muro" es el verbo. */
const OUTLET_UNREAD = new RegExp(String.raw`\b${OUTLET_NOUN}|\b(?:con|y|mas)(?: con)? (?:(?:su|una|la|1) )?toma\b(?! (?:de (?:agua|gas)|tod[oa]s?|el|la|los|las|un|una)\b)`);
const OUTLET_COUNT_NOTE = "La cantidad no se escoge: va una toma por aparato nuevo y una cada 1,2 m de mesón.";
/** Justo después de "cocina": ahí lo que sigue a las tomas es de la cocina ("cocina con tomas de 3 m" mide 3 m). */
const KITCHEN_HEAD = /^cocina(?: lineal| recta| integral)?$/;
/** Lo que sigue a las tomas y las describe a ellas ("a la derecha", "de 90 cm"), no una lista que continúa ("y horno") ni otro pedido ("sin altos"). */
const OUTLET_OWN_WORDS = /^ (?!(?:y|o|ni|con|sin|pero|mas)\b)[a-z0-9]/;
/**
 * Si la orden de cocina pide sus tomas, y la frase sin esas palabras, para leer lo demás como siempre. Solo cuenta lo dicho después de "cocina".
 * `counted` dice si se pidió una cantidad, y `unread`, si nombra tomas que no se leyeron ni como pedido ni como negación.
 */
/** Las palabras que se apartan de la orden se quitan. Si van después de un aparato y les sigue algo que las describe, queda un punto y coma en su lugar: así "y tomas a la derecha" o "y tomas de 90 cm" no le cambian la punta ni el ancho al aparato de antes. */
const gone = (m: string, offset: number, whole: string) => (!KITCHEN_HEAD.test(whole.slice(0, offset)) && OUTLET_OWN_WORDS.test(whole.slice(offset + m.length)) ? ";" : "");
function kitchenOutlets(t: string): { outlets: boolean; counted: boolean; unread: boolean; rest: string } {
  const at = kitchenAt(t), tail = t.slice(at);
  let denied = false, asked = false, counted = false;
  const deny = (m: string, offset: number, whole: string) => { denied = true; return gone(m, offset, whole); };
  // Primero lo negado: "sin tomas" no debe leerse después como un "con tomas" al que le falta algo.
  const plain = tail.replace(KITCHEN_OUTLETS_LATER, deny).replace(KITCHEN_NO_OUTLETS, deny).replace(KITCHEN_OUTLETS, (m: string, offset: number, whole: string) => { asked = true; counted ||= new RegExp(String.raw`\b${OUTLET_COUNT} ${OUTLET_NOUN}`).test(m); return gone(m, offset, whole); });
  if (!denied && !asked) return { outlets: false, counted: false, unread: OUTLET_UNREAD.test(tail), rest: t };
  return { outlets: asked && !denied, counted: counted && !denied, unread: false, rest: (t.slice(0, at) + plain).replace(/\s+/g, " ").trim() };
}

const BRIDGE_DET = String.raw`(?: (?:el|su|un|ese|ningun))?`;
/** El puente negado: "sin puente", "sin mueble puente", "pero sin el puente", "ni puente", "no pongas puente", "nada de puente", "ningún puente", "excepto el puente", "olvida el puente", "que no tenga puente". */
const KITCHEN_NO_BRIDGE = new RegExp(String.raw`(?:,? pero|,| y)? ?\b(?:sin(?: poner| incluir| nada de)?|ni(?: con)?|nada de|no(?: (?:me|le|les))?(?: (?:pongas|pongan|poner|quiero|incluyas|incluir|necesito|necesita|hace falta|agregues|instales|lleva|lleve))?|ningun|excepto|menos|salvo|olvida(?:te de)?|que no (?:tenga|lleve|traiga|incluya))${BRIDGE_DET} ${BRIDGE_NOUN}`, "g");
/** Negado con lo que va detrás: "y puente no", "el puente tampoco", "el puente no lo quiero", "el puente no lo pongas". */
const KITCHEN_BRIDGE_NOT = new RegExp(String.raw`(?:,? ?\b(?:pero|y|con|mas)|,)?${BRIDGE_DET} ${BRIDGE_NOUN}(?: todavia| aun| por ahora)? (?:no|tampoco)(?:(?: (?:me|te|se))?(?: lo| los)? (?:quiero|queremos|pongas|pongan|pon|necesito|necesitamos|incluyas|agregues|hace falta|va))?(?= ?(?:$|[,.;]))`, "g");
/** Y pedido, que es como sale sin decir nada: "y puente", "con mueble puente", "con su puente sobre la nevera". */
const KITCHEN_BRIDGE = new RegExp(String.raw`(?:,? ?\b(?:y|mas|con|incluye|incluyendo|pon|ponle|ponme|agrega|agregale|que (?:tenga|lleve|incluya|traiga))(?: (?:tambien|ademas))?(?: con)?|,)?${BRIDGE_DET} ${BRIDGE_NOUN}`, "g");
/** Si la orden de cocina quiere el mueble puente sobre la nevera (por defecto sí), y la frase sin esas palabras. Solo cuenta lo dicho después de "cocina". */
function kitchenBridge(t: string): { bridge: boolean; rest: string } {
  const at = kitchenAt(t), tail = t.slice(at);
  if (at < 0 || !/\bpuentes?\b/.test(tail)) return { bridge: true, rest: t };
  let denied = false;
  // El puente no tiene punta propia: va sobre la nevera. Si lo que sigue es una punta ("sin puente a la derecha"), es la de la nevera y queda pegada a ella. Lo demás que lo describa ("puente de 40 cm") se aparta, como con las tomas.
  const leave = (m: string, offset: number, whole: string) => (BRIDGE_THEN_SIDE.test(whole.slice(offset + m.length)) ? "" : gone(m, offset, whole));
  const deny = (m: string, offset: number, whole: string) => { denied = true; return leave(m, offset, whole); };
  const plain = tail.replace(KITCHEN_BRIDGE_NOT, deny).replace(KITCHEN_NO_BRIDGE, deny).replace(KITCHEN_BRIDGE, leave);
  return { bridge: !denied, rest: (t.slice(0, at) + plain).replace(/\s+/g, " ").trim() };
}

/** El material del mesón: "mesón de granito", "meson en granito", "encimera de cuarzo", "mesón postformado", "cubierta de melamina". */
const COUNTER_MATERIAL = /\b(?:(?:con|y|de|en)\s+)?(?:(?:un|el|una|la|su|los|las|sus)\s+)?(?:mesones|meson|encimeras?|cubiertas?|topes?)(?:\s+(?:de|en|a))?\s+(granito|cuarzo|postformado|melamina)\b/;
/** Con un mueble que tiene cubierta: "vuelve a melamina", "pásalo a granito", "cambia la cubierta a cuarzo". */
const COUNTER_SWITCH = /\b(?:vuelve(?:l[oa])?|pasa(?:l[oa])?|cambia(?:l[oa])?)(?:\s+(?:el meson|la cubierta|la encimera|el tope))?\s+(?:a|en)\s+(granito|cuarzo|postformado|melamina)\b/;
const MATERIAL_WORD: Record<string, CountertopMaterial> = { granito: "granito", cuarzo: "cuarzo", postformado: "postformado", melamina: "melamine" };
/** Las medidas de un calado: "de 78 x 48" (centímetros), "de 760 x 440", "de 76 x 44 cm". */
const CUT_DIMS = String.raw`\s+de\s+${NUM} ?${UNIT} ?(?:x|por) ?${NUM} ?${UNIT}(?![a-z])`;
/** "lavaplatos de 78 x 48", "calado del lavaplatos de 76 x 44". */
const CUT_SINK = new RegExp(String.raw`\b(?:(?:con|y)\s+)?(?:(?:el|un)\s+)?(?:calado\s+(?:del|de|para el)\s+)?lavaplatos(?:\s+de\s+sobreponer)?${CUT_DIMS}`);
/** "estufa de empotrar de 58 x 50", "calado de la estufa de 56 x 49". */
const CUT_COOKTOP = new RegExp(String.raw`\b(?:(?:con|y)\s+)?(?:(?:la|una)\s+)?(?:calado\s+(?:de la|para la|de)\s+(?:estufa|cubierta)(?:\s+de\s+empotrar)?|(?:estufa|cubierta)\s+de\s+empotrar)${CUT_DIMS}`);
/** Ancho y fondo de un calado leídos: la unidad del último número vale para los dos; sin unidad, como en obra (menos de 300 son centímetros). */
function cutSize(m: RegExpMatchArray): { width: number; depth: number } {
  const unit = m[4] ?? m[2] ?? (Math.max(Number(m[1]), Number(m[3])) >= 300 ? "mm" : undefined);
  return { width: toMm(Number(m[1]), m[2] ?? unit), depth: toMm(Number(m[3]), m[4] ?? unit) };
}

/**
 * El mesón de la orden de cocina: su material y las medidas de los calados, y la frase sin esas palabras (tapadas con espacios), para leer lo demás como siempre.
 * Solo cuenta lo dicho después de "cocina". "Mesón de melamina" es el de siempre: no pide nada.
 */
function kitchenCounter(t: string): { countertop?: { material: CountertopMaterial }; cutouts?: NonNullable<KitchenOptions["cutouts"]>; rest: string } {
  const at = kitchenAt(t);
  if (at < 0) return { rest: t };
  let tail = t.slice(at), countertop: { material: CountertopMaterial } | undefined;
  const cutouts: NonNullable<KitchenOptions["cutouts"]> = {};
  const blank = (m: RegExpMatchArray) => { tail = tail.slice(0, m.index!) + " ".repeat(m[0].length) + tail.slice(m.index! + m[0].length); };
  const mat = tail.match(COUNTER_MATERIAL);
  if (mat) { blank(mat); if (MATERIAL_WORD[mat[1]] !== "melamine") countertop = { material: MATERIAL_WORD[mat[1]] }; }
  const sink = tail.match(CUT_SINK);
  if (sink) { blank(sink); cutouts.sink = cutSize(sink); }
  const cook = tail.match(CUT_COOKTOP);
  if (cook) { blank(cook); cutouts.cooktop = cutSize(cook); }
  return { ...(countertop ? { countertop } : {}), ...(cutouts.sink || cutouts.cooktop ? { cutouts } : {}), rest: t.slice(0, at) + tail };
}

/**
 * Los muebles que comparten un mesón: el que lo lleva y los que van debajo de él, en el mismo muro y a la misma distancia de él.
 * Con un mueble que va debajo, el que lo lleva es el que lo cubre.
 */
function counterGroup(world: World, item: PlacedItem): PlacedItem[] {
  const near = (i: PlacedItem) => i.roomId === item.roomId && i.wall === item.wall && (i.gap ?? 0) === (item.gap ?? 0) && i.elevation === 0 && i.kind === "cabinet";
  const covers = (c: PlacedItem, i: PlacedItem) => { const k = c.params.countertop!; return i.offset >= c.offset - (k.lead ?? 0) && i.offset + i.params.width <= c.offset + Math.max(c.params.width, k.span ?? c.params.width); };
  const carrier = item.params.countertop ? item : world.items.filter((c) => near(c) && c.params.countertop && covers(c, item)).sort((a, b) => b.offset - a.offset)[0];
  if (!carrier) return [item];
  return [carrier, ...world.items.filter((i) => i !== carrier && near(i) && i.params.underCountertop && !i.params.countertop && covers(carrier, i))];
}

/** Cambia el material del mesón de un mueble y de los que lo comparten, de una vez: si alguno no se puede, no cambia nada. */
function counterMaterialCommand(world: World, item: PlacedItem, mat: CountertopMaterial, sel: Selection): CommandResult {
  const group = counterGroup(world, item), carrier = group[0], snapshot = JSON.stringify(world.items);
  // Un mesón más grueso baja su cara de abajo: lo que va debajo de él (un lavavajillas, un mueble viejo) tiene que seguir cabiendo, como al armar la cocina.
  const c0 = carrier.params.countertop;
  if (c0) {
    const from = carrier.offset - (c0.lead ?? 0), to = carrier.offset + Math.max(carrier.params.width, c0.span ?? carrier.params.width);
    const oldBottom = carrier.elevation + carrier.params.height - counterThickness(carrier.params);
    const newBottom = carrier.elevation + carrier.params.height - (mat === "melamine" ? carrier.params.boardThickness ?? 18 : COUNTERTOPS[mat].thickness);
    const below = newBottom < oldBottom && world.items.find((i) => !group.includes(i) && i.roomId === carrier.roomId && i.wall === carrier.wall && (i.gap ?? 0) === (carrier.gap ?? 0)
      && i.offset < to && i.offset + i.params.width > from && i.elevation < newBottom && i.elevation + i.params.height > newBottom);
    if (below) throw new Error(`${below.name} mide ${below.elevation + below.params.height} mm de alto y bajo un mesón ${countertopWords(mat)} caben ${newBottom - carrier.elevation} mm. El mesón sigue ${countertopWords(countertopMaterial(carrier.params))}.`);
  }
  try {
    const c = carrier.params.countertop;
    if (c) {
      const { material: _m, joints: _j, ...rest } = c;
      // Las uniones van sobre los costados de los muebles y lejos de los calados, como en la cocina.
      const lead = c.lead ?? 0, total = Math.max(carrier.params.width, c.span ?? carrier.params.width) + lead;
      const spots = group.flatMap((i) => [i.offset - carrier.offset, i.offset + i.params.width - carrier.offset]).map((u) => u + lead);
      const holes = (c.cutouts ?? []).map((h): [number, number] => [(h.x ?? 0) + lead, (h.x ?? 0) + lead + (h.width ?? 0)]);
      const joints = mat === "melamine" ? undefined : pickJoints(total, COUNTERTOPS[mat].maxLength, spots, holes)?.map((u) => u - lead);
      updateItem(world, carrier.id, { params: { countertop: { ...rest, ...(mat === "melamine" ? {} : { material: mat }), ...(joints?.length ? { joints } : {}) } } });
    }
    for (const i of group) if (i !== carrier) updateItem(world, i.id, { params: { underCountertop: mat === "melamine" ? true : { material: mat } } });
  } catch (e) {
    world.items.splice(0, world.items.length, ...(JSON.parse(snapshot) as PlacedItem[]));
    throw e;
  }
  const t = counterThickness(carrier.params), pieces = itemModel(carrier).panels.filter((x) => /^countertop(-\d+)?$/.test(x.id)).length;
  const who = group.length > 1 ? `${carrier.name} y los ${group.length - 1} muebles que comparten su mesón` : carrier.name;
  const what = carrier.params.countertop && (carrier.params.countertop.span ?? 0) > carrier.params.width ? "mesón" : "cubierta";
  const body = `${group.length > 1 ? "Los cuerpos quedan" : "El cuerpo queda"} de ${carrier.params.height - t} mm y el alto total sigue en ${carrier.params.height}.`;
  return { ok: true, understood: true, select: sel, message: mat === "melamine"
    ? `${who}: ${what} de melamina, del mismo tablero. ${body}`
    : `${who}: ${what} ${countertopWords(mat, what === "cubierta")}, de ${t} mm${pieces > 1 ? `, en ${pieces} piezas` : ""}. ${body} Se compra por metro y ${what === "cubierta" ? "la" : "lo"} corta la tienda.` };
}

/** La isla de la cocina: "isla", "una isla", "isla central", con su ancho ("isla de 1,8 m", "isla de 180 cm de largo") y su pasillo ("y pasillo de 1,1 m", ", pasillo de 110 cm"). */
const ISLAND_AISLE = String.raw`(?:,| y| e| con)(?: con)?(?: (?:un|el|su))? pasillo(?: de trabajo)?(?: de)? ${NUM}(?!\.?\d) ?${UNIT}`;
const KITCHEN_ISLAND = new RegExp(String.raw`(?:,? ?\b(?:y|e|con|mas)(?: (?:tambien|ademas))?(?: con)?)? (?:una |la |su )?isla(?: central| al centro| en el centro| en medio)?(?: de ${NUM}(?!\.?\d) ?${UNIT}(?: de (?:ancho|largo))?)?(?:${ISLAND_AISLE})?(?![a-z])`);
/** El pasillo dicho en otro sitio de la orden, no pegado a la isla: "cocina con nevera, pasillo de 1,2 m e isla", "cocina con isla y nevera, pasillo de 1,2 m". */
const KITCHEN_AISLE = new RegExp(String.raw`(?:,? ?\b(?:y|e|con)(?: con)?|,)(?: (?:un|el|su))? pasillo(?: de trabajo)?(?: de)? ${NUM}(?!\.?\d) ?${UNIT}(?![a-z])`);
/** Lo que es de la isla misma: desde "isla" hasta el siguiente conector. Las medidas de un aparato ("nevera de 70 x 180 x 70") no son de ella. */
const ISLAND_OWN = /\bisla\b.*?(?=,| y | e | con |$)/;
/** Negada: "sin isla", "pero sin isla", "ni isla". */
const KITCHEN_NO_ISLAND = /(?:,? pero|,| y)? ?\b(?:sin|ni)(?: (?:la|una))? isla(?: central)?(?![a-z])/g;
/**
 * Si la orden de cocina pide la isla, con su ancho y su pasillo, y la frase sin esas palabras, para leer lo demás como siempre. Solo cuenta lo dicho después de "cocina".
 * Con sus medidas ("cocina con isla de 180 x 90 x 60") la isla es un mueble suelto, como siempre: no se aparta. Las medidas de otra cosa de la orden no cuentan.
 * El pasillo se lee pegado a la isla o en otro sitio de la orden.
 */
function kitchenIsland(t: string): { island?: true | KitchenIslandOption; rest: string } {
  const at = kitchenAt(t), own = at < 0 ? null : t.slice(at).match(ISLAND_OWN);
  if (!own || parseDims(own[0])) return { rest: t };
  let tail = t.slice(at), denied = false;
  tail = tail.replace(KITCHEN_NO_ISLAND, (m: string, offset: number, whole: string) => { denied = true; return gone(m, offset, whole); });
  const m = tail.match(KITCHEN_ISLAND);
  if (!m && !denied) return { rest: t };
  let island: true | KitchenIslandOption | undefined;
  if (m) {
    tail = tail.slice(0, m.index!) + gone(m[0], m.index!, tail) + tail.slice(m.index! + m[0].length);
    const width = m[1] !== undefined ? toMm(Number(m[1]), m[2]) : undefined;
    let aisle = m[3] !== undefined ? toMm(Number(m[3]), m[4]) : undefined;
    const apart = aisle === undefined ? tail.match(KITCHEN_AISLE) : null;
    if (apart) {
      tail = tail.slice(0, apart.index!) + gone(apart[0], apart.index!, tail) + tail.slice(apart.index! + apart[0].length);
      aisle = toMm(Number(apart[1]), apart[2]);
    }
    island = width === undefined && aisle === undefined ? true : { ...(width !== undefined ? { width } : {}), ...(aisle !== undefined ? { aisle } : {}) };
  }
  return { ...(island && !denied ? { island } : {}), rest: (t.slice(0, at) + tail).replace(/\s+/g, " ").trim() };
}

const KITCHEN_APPLIANCE: [string, KitchenApplianceType][] = [["nevera|refrigeradora?|nevecon|frigorifico", "fridge"], ["lavavajillas?|lavaplatos electrico", "dishwasher"], ["estufa de piso", "range"], ["horno", "oven"]];
/** Todo aparato que la frase puede nombrar: los que la cocina acomoda, los que no y "electrodomésticos" en general. */
const KITCHEN_NAMES = `${KITCHEN_APPLIANCE.map(([words]) => words).join("|")}|lavadora|secadora|microondas|torre|electrodomesticos|aparatos`;
const KITCHEN_NAMED = `(?: el| la| los| las| un| una)? (?:${KITCHEN_NAMES})\\b`;
/** Una estufa eléctrica: "estufa eléctrica", "estufa de inducción", "placa de inducción", "vitrocerámica". No es un aparato de la orden: va sobre el mueble del horno, que es el que se pide. */
const ELECTRIC_STOVE = String.raw`(?:(?:estufa|fogon|placa|cubierta|parrilla|anafe)(?: de| a)? (?:electric[ao]|induccion|vitroceramica)|vitroceramica|induccion)\b`;
/** Negada, sola o al final de una lista de aparatos: "sin estufa eléctrica", "sin horno ni estufa de inducción", "nada de vitrocerámica". */
const NO_ELECTRIC_STOVE = new RegExp(String.raw`\b(?:sin|ni|nada de|no(?: (?:quiero|pongas|necesito|lleva|hace falta))?)(?:${KITCHEN_NAMED}(?:,| y| o| ni))*(?: (?:la|una|el|un|con))?(?: de)? ${ELECTRIC_STOVE}`, "g");
/** La orden nombra una estufa eléctrica después de "cocina", sin negarla. */
const namesElectricStove = (t: string) => new RegExp(String.raw`\b${ELECTRIC_STOVE}`).test(t.slice(kitchenAt(t)).replace(NO_ELECTRIC_STOVE, ""));
/** Cómo marcar la zona de cocción cuando se nombra la estufa eléctrica y no el horno. La cocina ya está armada cuando se lee: primero se deshace. */
const COOK_HINT = 'Para marcar la zona de cocción de la estufa eléctrica, deshaz y pide la cocina otra vez con "y horno" justo después de la estufa: la estufa va sobre el mueble del horno.';
/**
 * Aparatos que la frase niega o solo usa de referencia, con los que sigan en la misma lista: "sin nevera ni horno", "sin lavavajillas y horno", "no quiero horno", "no me pongas nevera", "nada de nevera", "junto a la nevera".
 * Después de "no" caben hasta dos palabras que no cambien de tema ("no altos, con nevera" no niega la nevera), y "no olvides el horno" o "que no falte la nevera" piden el aparato.
 */
const KITCHEN_OFF = new RegExp(`\\b(?:sin(?: incluir| poner| contar| nada| ningun tipo)?|ni(?: con)?|no(?! (?:(?:te|se|me|nos) )?(?:olvid|falt))(?: (?!(?:y|o|con|sin|ni|pero|sino|solo|si)\\b)[a-z]+){0,2}|nada|ningun|ninguna|libre(?= de\\b)|menos|excepto|salvo|junto al?|al lado del?|frente al?|enfrente del?|cerca del?|lejos del?|hasta|desde|entre|despues del?|antes del?)(?: dejar)?(?: espacio| hueco| sitio| lugar| campo)?(?: para| de)?${KITCHEN_NAMED}(?:(?:,| y| o| ni)${KITCHEN_NAMED})*`, "g");
/** Lo que arranca una negación, entre todo lo que casa con `KITCHEN_OFF`: solo eso veta al aparato. */
const KITCHEN_DENIED = /^(?:sin|ni|no|nada|ningun|ninguna|libre|menos|excepto|salvo)\b/;
/** El "no" que va después del nombre y cierra la idea: "pero nevera no", "la nevera no, el horno sí". */
const KITCHEN_POST_NO = new RegExp(`\\b(?:${KITCHEN_NAMES}) no(?= ?(?:$|[,.;]))`, "g");
/** Lo que describe al aparato y no es su ancho: "de 2 puertas", "de dos puertas", "de 300 litros", "de 4 fuegos", "de 2 niveles", "de 1,8 m de alto", "de 2 m de alta". */
const NOT_WIDTH = new RegExp(String.raw`(?: de)? (?:${NUM}(?!\.?\d)|dos|tres|cuatro|cinco|seis) ?(?:(?:puertas?|puestos?|quemadores?|fogones|hornillas?|fuegos?|boquillas?|parrillas?|niveles|nivel|cuerpos?|bandejas?|canastas?|cajones|cajon|servicios?|cubiertos?|litros?|lts?|l|pies|pulgadas?|kilos?|kg)\b|${UNIT} de (?:alt[oa]|altura|fondo|profundidad)\b)`, "g");
/** Lo que puede ir entre el nombre del aparato y su sitio sin pasar a otro aparato: "nevera de 90 cm de ancho", "nevera blanca". No salta un "no", un "lejos" ni el lado hacia donde abre la puerta. */
const SAME_ITEM = String.raw`(?: (?!(?:y|o|con|sin|ni|pero|no|lejos|abr[ae]n?|apertura|bisagras?|${KITCHEN_NAMES})\b)[a-z0-9.]+){0,6}?`;
/** Una o dos palabras que describen al aparato antes de su ancho: "grande", "angosto", "a gas". */
const DESCRIBED = String.raw`(?: (?:a|de) gas| (?!(?:y|o|con|sin|ni|pero|no|a|al|en|de|del|para|por|que|${KITCHEN_NAMES})\b)[a-z]+){1,2}`;
/** Punta de la nevera: "a la derecha", "pegada a la izquierda", "en el extremo derecho", "del lado derecho", "contra la pared izquierda". */
const SIDE_WORD = String.raw`(?: pegad[oa]| contra)?(?: a| al| en| del| de| hacia)?(?: la| el)?(?: lado| extremo| esquina| punta| pared| muro| costado| parte| mano)? (izquierd[oa]|derech[oa])\b`;
/** Una punta justo después de las palabras del puente: "a la derecha", "a 50 cm de la izquierda". */
const BRIDGE_THEN_SIDE = new RegExp(String.raw`^(?:${SIDE_WORD}| a ${NUM} ?${UNIT} (?:de|desde) (?:la |el )?(?:pared |muro |esquina |lado |borde |extremo )?(?:izquierd|derech))`);
/** Sitios sin número que `parseAnchor` lee como arranque. Dichos después de un aparato son de ese aparato, no de la cocina. */
const WORD_ANCHOR = /(?:(?:pegad[ao] a|contra|desde) la|en la esquina) (?:izquierda|derecha)|centrad[ao]|al centro|en el centro|centra(?:l[ao])?\b/g;

/** El horno de torre dicho de varias formas: "horno de torre", "horno en torre", "torre de horno", "torre para el horno", "horno en columna". Queda como "torre". */
const TOWER_OVEN = /torres? (?:de|para)(?: el| un| los)? hornos?|columnas? (?:de|para)(?: el| un| los)? hornos?|hornos? (?:de |en )?(?:torre|columna)\b/g;
/** Lo que se guarda en una torre que no es la del horno. */
const TOWER_THING = "lavadoras?|secadoras?|lavado|microondas|despensas?|despenser[ao]s?|alacenas?|escoberos?|neveras?|nevecon|refrigeradoras?|refrigeradores?|frigorificos?|congeladoras?|congeladores?|vinotecas?|cafeteras?|lavavajillas?";
/**
 * La torre de otra cosa no es la del horno, y como hoy, va aparte: "torre de microondas", "torre para la nevera", "torre de lavado", "torre despensera",
 * "torre lavadora secadora", "lavadora y secadora en torre", "microondas en torre". La del horno ya quedó como "torre" sola.
 */
const TOWER_OTHER = new RegExp(String.raw`\btorres? (?:(?:de|para)(?: (?:el|la|los|las|un|una))? )?(?:${TOWER_THING})\b|\b(?:${TOWER_THING}) en torres?\b`, "g");

/** Lo que la frase le pide a la cocina: aparatos, si nombra otros que no acomoda, y la frase sin los sitios que son de un aparato y no de la cocina. */
function kitchenAsk(t: string): { appliances: KitchenApplianceOption[]; others: boolean; clean: string } {
  const at = kitchenAt(t);
  // Los aparatos se leen solo después de "cocina". "horno microondas" es un microondas, "horno de torre" una torre, y "estufa de 4 puestos con horno" una estufa de piso.
  // "torre" sola es la del horno: "cocina con torre".
  const said = t.slice(at).replace(/horno (?:de )?microondas/g, "microondas").replace(TOWER_OVEN, "torre").replace(/ (?:al|por lo) menos\b| no frost\b/g, "");
  const tail = said.replace(NOT_WIDTH, "")
    .replace(/\bestufa((?: (?!con |y |sin |ni )[a-z0-9.]+){0,5}?) con horno\b/g, (_, mid: string) => `estufa de piso${mid.replace(" de piso", "")}`);
  // Lo negado y lo que solo es referencia se tapa con espacios: así no cuenta como pedido ni se le lee ancho o punta. Solo lo negado veta al aparato.
  const off = [...(tail.match(KITCHEN_OFF) ?? []).filter((m) => KITCHEN_DENIED.test(m)), ...(tail.match(KITCHEN_POST_NO) ?? [])].join(" ");
  const asked = tail.replace(KITCHEN_OFF, (m) => " ".repeat(m.length)).replace(KITCHEN_POST_NO, (m) => " ".repeat(m.length));
  // La torre de otra cosa cuenta como hoy, entre lo que se pone aparte; solo la que queda es la del horno.
  const otherTower = (asked.match(TOWER_OTHER) ?? []).some((m) => /\btorre\b/.test(m));
  const others = /lavadora|secadora|microondas/.test(asked) || otherTower;
  // El horno va en torre si la frase la pide y no la niega: "sin torre" o "con horno sin torre" lo dejan bajo el mesón. "sin torre de microondas" no niega la del horno.
  const hide = (x: string) => x.replace(TOWER_OTHER, (m) => " ".repeat(m.length));
  const own = hide(tail), ownOff = [...(own.match(KITCHEN_OFF) ?? []).filter((m) => KITCHEN_DENIED.test(m)), ...(own.match(KITCHEN_POST_NO) ?? [])].join(" ");
  const tower = /\btorre\b/.test(hide(asked)) && !/\btorre\b/.test(ownOff);
  const all = /\b(?:electrodomesticos|aparatos)\b/.test(asked);
  const appliances: KitchenApplianceOption[] = [];
  for (const [words, type] of KITCHEN_APPLIANCE) {
    const named = new RegExp(`\\b(?:${words})\\b`);
    // "con electrodomésticos" son nevera, lavavajillas y horno; el horno sobra si ya se pidió estufa de piso.
    const implied = all && type !== "range" && !(type === "oven" && appliances.some((a) => a.type === "range"));
    if (named.test(off) || !(named.test(asked) || implied || (type === "oven" && tower))) continue;
    const ask: KitchenApplianceOption = { type, ...(type === "oven" && tower ? { tower: true } : {}) };
    // El ancho va pegado al nombre ("nevera de 90 cm"), o después de una o dos palabras que lo describen, y entonces con unidad ("nevera grande de 90 cm", "estufa de piso a gas de 76 cm").
    const w = type !== "oven" && (asked.match(new RegExp(`\\b(?:${words})(?: de)? ${NUM}(?!\\.?\\d) ?${UNIT}\\b`)) ?? asked.match(new RegExp(`\\b(?:${words})${DESCRIBED} de ${NUM}(?!\\.?\\d) ?(mm|milimetros?|cm|centimetros?|metros?|mts?|m)\\b`)));
    if (w) ask.width = toMm(Number(w[1]), w[2]);
    if (type === "fridge") {
      // El alto se lee antes de descartarlo como ancho, y solo si acompaña a la nevera: "nevera de 185 cm de alto", "nevera de 80 cm y 190 cm de alto".
      // También entre paréntesis o tras dos puntos ("nevera (185 cm de alto)", "nevera: 185 cm de alto"), y con la palabra antes del número ("nevera de alto 185 cm", "nevera alta de 185 cm"):
      // en esa forma solo cuenta desde 1 m, para que "nevera alta de 80 cm" siga siendo un ancho. En "nevera de 80 x 185", el segundo número es el alto si cae entre 1400 y 2100.
      const bare = said.replace(/[():]/g, " ").replace(/\s+/g, " ");
      const tall = bare.match(new RegExp(`\\b(?:${words})${SAME_ITEM}(?:,| y|, y)?(?: de| con)? ${NUM}(?!\\.?\\d) ?${UNIT} de (?:alt[oa]|altura)\\b`));
      const named = bare.match(new RegExp(`\\b(?:${words})${SAME_ITEM}(?:,| y|, y)?(?: de| con)? (?:alt[oa]|altura)(?: de)? ${NUM}(?!\\.?\\d) ?${UNIT}\\b`));
      const sized = said.match(new RegExp(`\\b(?:${words})(?: de)? (${NUM} ?${UNIT} ?(?:x|por) ?${NUM} ?${UNIT}(?: ?(?:x|por) ?${NUM} ?${UNIT})?)`));
      const second = sized ? parseDims(sized[1])?.[1] : undefined;
      if (tall) ask.height = toMm(Number(tall[1]), tall[2]);
      else if (named && toMm(Number(named[1]), named[2]) >= 1000) {
        ask.height = toMm(Number(named[1]), named[2]);
        // "nevera alta de 185 cm" también casa con el ancho de una nevera descrita: ese número era el alto.
        if (ask.width === ask.height) delete ask.width;
      } else if (second !== undefined && second >= 1400 && second <= 2100) ask.height = second;
      const far = asked.match(new RegExp(`\\b(?:${words})${SAME_ITEM} a ${NUM} ?${UNIT} (?:de|desde) (?:la |el )?(?:pared |muro |esquina |lado |borde |extremo )?(izquierd|derech)`));
      const near = asked.match(new RegExp(`\\b(?:${words})${SAME_ITEM}${SIDE_WORD}`));
      // Con las dos en la frase ("nevera a la derecha a 50 cm de la izquierda"), manda la que va junto al nombre.
      if (far && !(near && near[0].length < far[0].length)) ask.side = far[3] === "izquierd" ? "left" : "right";
      else if (near) ask.side = near[1].startsWith("izq") ? "left" : "right";
    }
    appliances.push(ask);
  }
  // "nevera a 20 cm de la izquierda" también arranca la cocina ahí. "nevera pegada a la izquierda" u "horno en la esquina izquierda" no la anclan.
  const first = tail.search(new RegExp(`\\b(?:${KITCHEN_NAMES})\\b`));
  return { appliances, others, clean: t.slice(0, at) + (first < 0 ? tail : tail.slice(0, first) + tail.slice(first).replace(WORD_ANCHOR, "")) };
}

/** Coloca un electrodoméstico con sus medidas de costumbre, o las que se digan: "nevera de 70 x 180 x 70 a 10 cm de la derecha". */
function createAppliance(world: World, sel: Extract<Selection, { kind: "wall" }>, t: string, type: string): CommandResult {
  const room = getRoom(world, sel.roomId);
  const spec = APPLIANCES[type];
  const dims = parseDims(t);
  const [width, height, depth] = [dims?.[0] ?? spec.width, dims?.[1] ?? spec.height, dims?.[2] ?? spec.depth];
  const offset = offsetFor(parseAnchor(t), wallLength(room, sel.wall), width);
  const elevation = fromFloor(t) ?? (type === "microwave" ? 1000 : type === "oven" && /torre|empotrad|alto/.test(t) ? 800 : 0);
  const gap = parseGap(t);
  const item = placeCabinet(world, { roomId: room.id, wall: sel.wall, offset, elevation, gap: typeof gap === "number" ? gap : undefined, params: { width, height, depth }, appliance: { type } });
  return { ok: true, understood: true, select: { kind: "item", itemId: item.id }, message: `${item.name} de ${width} x ${height} x ${depth} mm en el ${WALL_NAMES[sel.wall]}, de ${offset} a ${offset + width} mm${elevation ? `, a ${elevation} mm del piso` : ""}. Necesita al frente ${spec.clearance} mm libres${spec.needs.length ? ` y cerca: ${spec.needs.map((k) => ({ outlet: "toma", water: "agua", drain: "desagüe", gas: "gas" } as Record<string, string>)[k]).join(", ")}` : ""}. Es un volumen de referencia: no entra al despiece ni al precio.` };
}

const SERVICE = /\b(agua|desague|desagues|sifon|gas|lavaplatos|lavamanos|lavadora|lavadero|sanitario|inodoro|ducha|regadera|calentador|estufa|fogon)\b/;
const FIXTURE_WORD: [RegExp, string][] = [[/lavaplatos|fregadero/, "lavaplatos"], [/lavamanos/, "lavamanos"], [/lavadora/, "lavadora"], [/lavadero/, "lavadero"], [/sanitario|inodoro/, "sanitario"], [/ducha|regadera/, "ducha"], [/calentador/, "calentador"], [/estufa|fogon/, "estufa"]];

/** Puntos de agua, desagüe y gas: sueltos ("punto de agua", "desagüe", "punto de gas") o el conjunto de un aparato ("punto de lavaplatos"). */
function createServicePoints(world: World, sel: Extract<Selection, { kind: "wall" }>, t: string): CommandResult {
  const room = getRoom(world, sel.roomId);
  const len = wallLength(room, sel.wall);
  const offset = offsetFor(parseAnchor(t), len, 0);
  const height = fromFloor(t) ?? lengthAfter(t, "altura|alto");
  const fixture = FIXTURE_WORD.find(([re]) => re.test(t))?.[1];
  let made;
  if (fixture) {
    if (height !== undefined) return fail(`Los puntos de ${FIXTURES[fixture].label.toLowerCase()} salen a su altura habitual. Créalos sin altura y luego selecciona el que quieras cambiar y di "a ${height} mm del piso".`);
    made = addFixture(world, room.id, fixture, sel.wall, offset, { hot: /caliente/.test(t) });
  } else {
    const kind = /gas/.test(t) ? "gas" : /desague|sifon/.test(t) ? "drain" : "water";
    made = [addPoint(world, room.id, { kind, wall: sel.wall, offset, height, ...(kind === "water" && /caliente/.test(t) ? { name: "Agua caliente" } : {}) })];
  }
  const p = made[made.length - 1];
  const note = fixture ? FIXTURES[fixture].note : undefined;
  return { ok: true, understood: true, select: { kind: "point", roomId: room.id, pointId: p.id }, message: `${fixture ? `${FIXTURES[fixture].label} en el ${WALL_NAMES[sel.wall]}, con eje a ${offset} mm de la izquierda: ` : `En el ${WALL_NAMES[sel.wall]}: `}${made.map((m) => `${m.name.toLowerCase()} a ${m.offset} mm de la izquierda y ${m.height} mm del piso`).join("; ")}.${note ? ` ${note}` : ""} Son alturas habituales: confírmalas con quien instala.` };
}

function createLights(world: World, roomId: string, t: string): CommandResult {
  const room = getRoom(world, roomId);
  const dist = wallDistances(t);
  const n = countOf(t, "luces|luz|lamparas?|bombillos?|plafones|plafon|rosetas?|focos?") ?? 1;
  const spots: { x: number; z: number }[] = [];
  if (Object.keys(dist).length) spots.push(blockPosition(room, 0, 0, dist));
  else {
    // Repartidas a lo largo del lado más largo, centradas en el otro.
    const alongX = room.width >= room.depth;
    for (let i = 0; i < n; i++) { const a = Math.round(((alongX ? room.width : room.depth) * (2 * i + 1)) / (2 * n)); spots.push(alongX ? { x: a, z: Math.round(room.depth / 2) } : { x: Math.round(room.width / 2), z: a }); }
  }
  const made = spots.map((s) => addPoint(world, room.id, { kind: "light", ...s }));
  const p = made[made.length - 1];
  return { ok: true, understood: true, select: { kind: "point", roomId: room.id, pointId: p.id }, message: `${made.length > 1 ? `${made.length} luces` : "Luz"} en el techo de ${room.name}: ${made.map((m) => `a ${m.x} mm del muro oeste y ${m.z} del norte`).join("; ")}.` };
}

function pointCommand(world: World, sel: Extract<Selection, { kind: "point" }>, t: string): CommandResult {
  const room = getRoom(world, sel.roomId);
  const p = room.points?.find((x) => x.id === sel.pointId);
  if (!p) return fail(`No existe el punto "${sel.pointId}".`);
  const done = (message: string): CommandResult => ({ ok: true, understood: true, select: sel, message });
  if (DELETE.test(t)) { removePoint(world, room.id, p.id); return { ok: true, understood: true, select: { kind: "room", roomId: room.id }, message: `${p.name}: ya no está en ${room.name}.` }; }
  // Otro punto de agua o de gas, o la cocina, pedidos con un punto de muro todavía seleccionado, van al muro de ese punto: así se escriben seguidos "punto de lavaplatos…", "punto de gas…" y "cocina…".
  if (p.wall && (/\bpuntos? de\b/.test(t) || asksForKitchen(t)) && !/\b(?:muev|corr[ea]|desplaza|sub[ei]|baja|levanta|eleva)/.test(t)) return wallCommand(world, { kind: "wall", roomId: room.id, wall: p.wall }, t);
  const L = firstLength(t);
  if (p.kind === "light") {
    const dist = wallDistances(t);
    if (Object.keys(dist).length || /centr/.test(t)) { updatePoint(world, room.id, p.id, blockPosition(room, 0, 0, dist, /centr/.test(t) ? undefined : { x: p.x!, z: p.z! })); return done(`${p.name}: a ${p.x} mm del muro oeste y ${p.z} del norte.`); }
    const dir = t.match(/\b(?:al|hacia el|para el) (norte|sur|este|oriente|oeste|occidente)\b/);
    if (L !== undefined && dir) {
      const to = WALL_WORD[dir[1]];
      updatePoint(world, room.id, p.id, to === "north" ? { z: p.z! - L } : to === "south" ? { z: p.z! + L } : to === "west" ? { x: p.x! - L } : { x: p.x! + L });
      return done(`${p.name}: a ${p.x} mm del muro oeste y ${p.z} del norte.`);
    }
    return unknown('En una luz puedes: "muévela 30 cm al este", "a 1 m del muro norte", "céntrala", "quítala".');
  }
  const where = () => `${p.name}: a ${p.offset} mm de la izquierda y ${p.height} mm del piso, en el ${WALL_NAMES[p.wall!]}.`;
  if (/gfci|proteccion/.test(t) && p.kind === "outlet") { updatePoint(world, room.id, p.id, { gfci: !/sin (gfci|proteccion)/.test(t) }); return done(`${p.name}: ${p.gfci ? "con" : "sin"} protección de falla a tierra.`); }
  const floor = fromFloor(t) ?? lengthAfter(t, "altura|alto");
  if (floor !== undefined) { updatePoint(world, room.id, p.id, { height: floor }); return done(where()); }
  if (L !== undefined && /\bsub[ei]|levanta|eleva/.test(t)) { updatePoint(world, room.id, p.id, { height: p.height! + L }); return done(where()); }
  if (L !== undefined && /\bbaja/.test(t)) { updatePoint(world, room.id, p.id, { height: p.height! - L }); return done(where()); }
  const anchor = parseAnchor(t);
  if (anchor) { updatePoint(world, room.id, p.id, { offset: offsetFor(anchor, wallLength(room, p.wall!), 0) }); return done(where()); }
  if (L !== undefined && /derecha|izquierda/.test(t)) { updatePoint(world, room.id, p.id, { offset: p.offset! + (/derecha/.test(t) ? L : -L) }); return done(where()); }
  return unknown('En una toma o un interruptor puedes: "muévela 20 cm a la derecha", "a 1 m de la izquierda", "a 1,1 m del piso", "súbela 10 cm", "con protección", "quítala".');
}

// ---------- Columnas, buitrones y esquinas cerradas ----------

const BLOCK = /\b(columna|pilar|buitron|ducto|chimenea|macizo|mocheta|muro bajo|medio muro|murete|poyo|recorte|recorta|recortar|esquina cerrada|cierra la esquina|en l\b|forma de l\b)/;
const CORNER: Record<string, [WallSide, WallSide]> = { noroeste: ["north", "west"], noreste: ["north", "east"], suroeste: ["south", "west"], sureste: ["south", "east"], nororiente: ["north", "east"], noroccidente: ["north", "west"], suroriente: ["south", "east"], suroccidente: ["south", "west"] };

/** Distancia pedida a cada muro: "a 2 m del muro oeste", "pegada al muro norte", "en la esquina noreste". */
function wallDistances(t: string): Partial<Record<WallSide, number>> {
  const out: Partial<Record<WallSide, number>> = {};
  const corner = t.match(/esquina (noroeste|noreste|suroeste|sureste|nororiente|noroccidente|suroriente|suroccidente)/);
  if (corner) for (const w of CORNER[corner[1]]) out[w] = 0;
  for (const m of t.matchAll(new RegExp(`(?:^|\\s)${NUM} ?${UNIT} (?:del|de la|de el) (?:muro|pared) (norte|sur|este|oriente|oeste|occidente)`, "g"))) out[WALL_WORD[m[3]]] = toMm(Number(m[1]), m[2]);
  for (const m of t.matchAll(/(?:pegad[oa] al?|contra el|contra la|en el|en la|sobre el) (?:muro|pared) (norte|sur|este|oriente|oeste|occidente)/g)) out[WALL_WORD[m[1]]] ??= 0;
  return out;
}

/** Posición de un macizo de `w` x `d` a partir de las distancias pedidas; lo que no se diga queda centrado. */
function blockPosition(room: { width: number; depth: number }, w: number, d: number, dist: Partial<Record<WallSide, number>>, fallback?: { x: number; z: number }): { x: number; z: number } {
  const x = dist.west !== undefined ? dist.west : dist.east !== undefined ? room.width - w - dist.east : fallback?.x ?? Math.round((room.width - w) / 2);
  const z = dist.north !== undefined ? dist.north : dist.south !== undefined ? room.depth - d - dist.south : fallback?.z ?? Math.round((room.depth - d) / 2);
  return { x, z };
}

const blockWhere = (room: { width: number; depth: number }, b: { x: number; z: number; width: number; depth: number }) => `a ${b.x} mm del muro oeste y ${b.z} mm del muro norte (quedan ${room.width - b.x - b.width} al este y ${room.depth - b.z - b.depth} al sur)`;

/** "esquina noreste" y sus variantes. */
const CORNER_WORD = /esquinas? (noroeste|noreste|suroeste|sureste|nororiente|noroccidente|suroriente|suroccidente)/;
const CORNER_NAME: Record<string, string> = { noroeste: "noroeste", noreste: "noreste", suroeste: "suroeste", sureste: "sureste", nororiente: "noreste", noroccidente: "noroeste", suroriente: "sureste", suroccidente: "suroeste" };

/**
 * Un recorte de `w` x `d` (ancho de oeste a este por fondo de norte a sur, como todo macizo) pegado a un solo muro: centrado o a la
 * distancia pedida desde la izquierda o la derecha de ese muro, mirándolo desde dentro.
 */
function cutoutOnWall(room: Room, wall: WallSide, w: number, d: number, anchor: Anchor): { x: number; z: number; width: number; depth: number } {
  const along = wall === "north" || wall === "south" ? w : d;
  const offset = offsetFor(anchor, wallLength(room, wall), along);
  const at = wall === "north" ? { x: offset, z: 0 } : wall === "south" ? { x: room.width - offset - w, z: room.depth - d } : wall === "east" ? { x: room.width - w, z: offset } : { x: 0, z: room.depth - offset - d };
  return { ...at, width: w, depth: d };
}

/** "Sala queda en L, con 17,0 m² de piso." */
const shapeNote = (room: Room) => { const s = roomShape(room), m2 = `${(roomArea(room) / 1e6).toFixed(1).replace(".", ",")} m² de piso`; return `${room.name} queda ${s === "rectangular" ? `con ${m2}` : s === "otra" ? `con recortes y ${m2}` : `${SHAPE_WORDS[s]}, con ${m2}`}.`; };

/** "en el muro norte, de 1500 a 3500 mm desde su izquierda". */
function onWallWords(room: Room, wall: WallSide, b: { x: number; z: number; width: number; depth: number }): string {
  const [a] = wall === "north" ? [b.x] : wall === "south" ? [room.width - b.x - b.width] : wall === "east" ? [b.z] : [room.depth - b.z - b.depth];
  const len = wall === "north" || wall === "south" ? b.width : b.depth;
  return `en el ${WALL_NAMES[wall]}, de ${a} a ${a + len} mm desde su izquierda`;
}

// ---------- Muros interiores sueltos ----------

/** Solo estas palabras crean un muro interior: "muro" a secas es el de la habitación ("muro norte", "corre el muro"). */
const INNER_WALL = /\b(?:muros? interior(?:es)?|tabiques?|muros? sueltos?)\b/;
const WALL_DIST = new RegExp(String.raw`\ba ${NUM} ?${UNIT} (?:del|de la) (?:muro|pared) (norte|sur|este|oriente|oeste|occidente)\b`, "g");

function createInnerWall(world: World, roomId: string, t: string): CommandResult {
  const room = getRoom(world, roomId);
  const example = '"muro interior de 2 m desde el muro norte a 1,5 m del muro oeste"';
  // "de 2 m", "de 2 m de largo", "de 10 cm de grosor", "grosor 15 cm", "largo 2,4 m".
  let length: number | undefined, thickness: number | undefined;
  // "de 2 m de alto" no es el largo: un muro interior va hasta el techo.
  const tall = /\bde (?:alto|altura)\b/.test(t);
  for (const m of t.matchAll(new RegExp(String.raw`\bde ${NUM} ?${UNIT}( de (?:grosor|espesor|largo|longitud))?`, "g"))) {
    if (!m[3] && /^ de (?:alto|altura)\b/.test(t.slice(m.index! + m[0].length))) continue;
    const v = toMm(Number(m[1]), m[2]);
    if (m[3] && /grosor|espesor/.test(m[3])) thickness ??= v; else length ??= v;
  }
  // "y 15 cm de grosor", "con 20 cm de grosor": el grosor también va antes de la palabra.
  const thickBefore = t.match(new RegExp(String.raw`(?:^|\s)${NUM} ?${UNIT} de (?:grosor|espesor)\b`));
  thickness = lengthAfter(t, "grosor|espesor") ?? (thickBefore ? toMm(Number(thickBefore[1]), thickBefore[2]) : undefined) ?? thickness ?? 100;
  const before = t.match(new RegExp(String.raw`(?:^|\s)${NUM} ?${UNIT} de (?:largo|longitud)\b`));
  length = lengthAfter(t, "largo|longitud") ?? (before ? toMm(Number(before[1]), before[2]) : undefined) ?? length;
  const from = t.match(/\bdesde (?:el muro|la pared) (norte|sur|este|oriente|oeste|occidente)\b/);
  const start = from ? WALL_WORD[from[1]] : undefined;
  const wallToWall = /\bde (?:muro|pared) a (?:muro|pared)\b/.test(t);
  const dists: Partial<Record<WallSide, number>> = {};
  for (const m of t.matchAll(WALL_DIST)) dists[WALL_WORD[m[3]]] = toMm(Number(m[1]), m[2]);
  // Sale de un muro hacia el de enfrente; si no se dice de cuál, lo dice el muro al que se mide la distancia (va paralelo a él).
  const along: "x" | "z" | undefined = start ? (start === "north" || start === "south" ? "z" : "x") : wallToWall ? (dists.west !== undefined || dists.east !== undefined ? "z" : dists.north !== undefined || dists.south !== undefined ? "x" : undefined) : undefined;
  if (!along) return fail(`Dime desde qué muro sale y a qué distancia de otro: ${example}.`);
  const across = along === "z" ? (dists.west !== undefined ? { w: "west" as const, d: dists.west } : dists.east !== undefined ? { w: "east" as const, d: dists.east } : undefined)
    : dists.north !== undefined ? { w: "north" as const, d: dists.north } : dists.south !== undefined ? { w: "south" as const, d: dists.south } : undefined;
  if (!across) return fail(`Dime a qué distancia de un muro ${along === "z" ? "este u oeste" : "norte o sur"} va: ${along === "z" ? example : '"tabique de 2,4 m a 1 m del muro sur desde el muro este"'}.`);
  const span = along === "z" ? room.depth : room.width;
  if (wallToWall) length = span;
  if (length === undefined) return fail(`${tall ? "Un muro interior va hasta el techo. " : ""}Dime cuánto mide de largo: ${example}, o "de muro a muro".`);
  const pos = start === "south" ? room.depth - length : start === "east" ? room.width - length : 0;
  const cross = across.w === "west" || across.w === "north" ? across.d : (along === "z" ? room.width : room.depth) - across.d - thickness;
  const { block, splits } = addInnerWall(world, room.id, { x: along === "z" ? cross : pos, z: along === "z" ? pos : cross, length, along, thickness });
  const way = along === "z" ? "de norte a sur" : "de oeste a este";
  const where = along === "z" ? `a ${block.x} mm del muro oeste y ${room.width - block.x - block.width} del muro este` : `a ${block.z} mm del muro norte y ${room.depth - block.z - block.depth} del muro sur`;
  return {
    ok: true, understood: true, select: { kind: "block", roomId: room.id, blockId: block.id },
    message: `${block.name} de ${length} mm de largo y ${thickness} de grosor, ${way}${wallToWall ? ", de muro a muro" : start ? `, desde el ${WALL_NAMES[start]}` : ""}, ${where}.${tall ? " Va hasta el techo." : ""}${splits ? ` ${splitWallNote(room)}` : ""} ${room.name} queda con ${(roomArea(room) / 1e6).toFixed(1).replace(".", ",")} m² de piso.`,
  };
}

// ---------- Trasladar una habitación ----------

const WITH_NEIGHBORS = String.raw`(?: (?:con|junto con|y) (?:sus|las) vecinas)`;
/** "mueve la habitación 1 m al este", "muévela 50 cm al sur", "muévela con sus vecinas 2 m al norte", "mueve toda la casa 1 m al oeste"; sin hacia dónde, el grupo 5 queda vacío y se pregunta. */
const ROOM_MOVE = new RegExp(String.raw`^(?:por favor )?(?:mueve|muevela|muevelo|desplaza|desplazala|traslada|trasladala|corre|correla)(?: (la habitacion|el cuarto|la pieza|el recinto|esta habitacion|toda la casa|la casa entera|la casa|todo))?(${WITH_NEIGHBORS})?(?: unos| en)? ${NUM} ?${UNIT}(?:(?: (?:hacia|para))?(?: el| al| a la)? (norte|sur|este|oriente|oeste|occidente))?(${WITH_NEIGHBORS})?$`);

function roomMoveCommand(world: World, roomId: string, t: string): CommandResult | null {
  const m = t.match(ROOM_MOVE);
  if (!m) return null;
  if (!m[5]) return fail('Dime hacia dónde: "muévela 50 cm al sur". Puede ser al norte, al sur, al este o al oeste.');
  const amount = toMm(Number(m[3]), m[4]), to = WALL_WORD[m[5]];
  if (!amount) return fail('Dime cuánto moverla: "muévela 50 cm al sur".');
  const all = !!m[1] && /casa|todo/.test(m[1]);
  const dx = to === "east" ? amount : to === "west" ? -amount : 0, dz = to === "south" ? amount : to === "north" ? -amount : 0;
  const move = moveRoom(world, roomId, dx, dz, { withNeighbors: !!(m[2] || m[6]), all });
  return { ok: true, understood: true, select: { kind: "room", roomId }, message: describeRoomMove(move) };
}

// ---------- Habitaciones en L, T y U desde cero ----------

const SHAPE_ASK = /\ben (?:forma de )?(l|u|t|ele)\b/;
const CUT_CLAUSE = /,? ?\b(?:sin (?:(?:la|las) )?esquinas?|con (?:la |las )?esquinas? (?=[a-z ]*\brecortadas?\b)|(?:con )?(?:un |el |dos |los )?recortes?)\b/;
/** Dónde va la habitación ("al sur de la cocina", "junto a la sala desplazada 50 cm"), aunque venga después del recorte. */
const PLACE_CLAUSE = new RegExp(String.raw`,? ?\b(?:(?:al|a la|hacia el) (?:norte|sur|este|oriente|oeste|occidente) de(?:l| la| el)?|(?:arriba|abajo|junto|pegad[ao]|al lado) (?:de|a)(?:l| la| el)?) (?!muro|pared)[a-z][a-z0-9 ]*?(?=,|$| desplazad[ao]| corrid[ao]| de \d| sin | con )(?: (?:desplazad[ao]|corrid[ao])(?: de| a| en)? ${NUM} ?${UNIT})?`);
const DIMS_ALL = new RegExp(String.raw`${NUM} ?${UNIT} ?(?:x|por) ?${NUM} ?${UNIT}`, "g");
const SHAPE_EXAMPLE: Record<"L" | "U" | "T", string> = {
  L: '"habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5"',
  U: '"habitación en U de 5 x 4 con un recorte de 2 x 1 al centro del muro norte"',
  T: '"habitación en T de 6 x 4 sin las esquinas suroeste y sureste de 2 x 1,5"',
};

/** "habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5": la habitación y sus recortes, todo o nada. `null` si no pide recortes. */
function shapedRoomCommand(world: World, t: string, raw: string): CommandResult | null {
  const shapeM = t.match(SHAPE_ASK), at = t.search(CUT_CLAUSE);
  if ((!shapeM && at < 0) || !parseDims(at >= 0 ? t.slice(0, at) : t)) return null;
  // "cocina en L" sin recorte habla de los muebles de la cocina, no de la forma del cuarto: se crea la habitación como siempre.
  if (at < 0 && kitchenWord(t)) return null;
  const asked = shapeM ? (shapeM[1] === "ele" ? "L" : (shapeM[1].toUpperCase() as "L" | "U" | "T")) : undefined;
  let head = at >= 0 ? t.slice(0, at) : t, clause = at >= 0 ? t.slice(at) : "";
  // "… sin la esquina noroeste de 1,5 x 1,5 al sur de la cocina": dónde va es de la habitación, no del recorte.
  const place = clause.match(PLACE_CLAUSE);
  if (place) { head = `${head} ${place[0].replace(/^,? ?/, "")}`; clause = clause.replace(place[0], ""); }
  const corners = [...new Set([...clause.matchAll(/\b(noroeste|noreste|suroeste|sureste|nororiente|noroccidente|suroriente|suroccidente)\b/g)].map((x) => CORNER_NAME[x[1]]))];
  const walls = [...new Set([...clause.matchAll(/\bmuro (norte|sur|este|oriente|oeste|occidente)\b/g)].map((x) => WALL_WORD[x[1]]))];
  const wallM = corners.length ? null : clause.match(/\bmuro (norte|sur|este|oriente|oeste|occidente)\b/);
  const ex = SHAPE_EXAMPLE[asked ?? (wallM ? "U" : corners.length > 1 ? "T" : "L")];
  if (!corners.length && !wallM) return fail(`Dime ${asked === "U" ? "en qué muro va el recorte" : asked === "T" ? "las dos esquinas de un mismo muro que se recortan" : "qué esquina se recorta"} y de qué tamaño: ${ex}.`);
  // Lo que no se puede hacer con una sola orden se dice, sin crear nada a medias.
  const sizes = new Set([...clause.matchAll(DIMS_ALL)].map((m) => String(parseDims(m[0]))));
  if (walls.length > 1 || (corners.length && walls.length)) return fail(`Con una orden va un recorte en un solo muro, o en esquinas. Crea la habitación con uno y después, con ella seleccionada, agrega el otro: "recorte de 2 x 1 al centro del muro sur".`);
  if (sizes.size > 1) return fail(`Con una orden, los recortes de las esquinas van del mismo tamaño. Crea la habitación con uno y después, con ella seleccionada, agrega el otro: "recorta la esquina noreste 2 x 1,5 m".`);
  const cut = parseDims(clause);
  if (!cut) return fail(`Dime el tamaño del recorte, ancho (de oeste a este) por fondo (de norte a sur): ${ex}.`);
  const [cw, cd] = cut;
  const before = JSON.stringify({ rooms: world.rooms, items: world.items });
  const made = createRoomFrom(world, head, raw);
  if (!made.ok || made.select?.kind !== "room") return made;
  const room = getRoom(world, made.select.roomId);
  try {
    if (wallM) addCutout(world, room.id, cutoutOnWall(room, WALL_WORD[wallM[1]], cw, cd, parseAnchor(clause)));
    for (const c of corners) {
      const [ns, ew] = CORNER[c];
      addCutout(world, room.id, { x: ew === "west" ? 0 : room.width - cw, z: ns === "north" ? 0 : room.depth - cd, width: cw, depth: cd });
    }
  } catch (e) {
    const back = JSON.parse(before) as Pick<World, "rooms" | "items">;
    world.rooms = back.rooms; world.items = back.items;
    const msg = (e as Error).message;
    return fail(`No creé la habitación: ${msg.charAt(0).toLowerCase()}${msg.slice(1)}`);
  }
  const shape = roomShape(room);
  const what = wallM ? `un recorte de ${cw} x ${cd} mm ${onWallWords(room, WALL_WORD[wallM[1]], room.blocks![0])}`
    : `${corners.length > 1 ? `${corners.length === 2 ? "dos" : corners.length} recortes` : "un recorte"} de ${cw} x ${cd} mm en ${corners.length > 1 ? `las esquinas ${corners.slice(0, -1).join(", ")} y ${corners[corners.length - 1]}` : `la esquina ${corners[0]}`}`;
  // "otra": "Queda con dos recortes …" (sin repetir "con recortes").
  const form = shape === "rectangular" ? "Queda rectangular, con" : shape === "otra" ? "Queda con" : `Queda ${SHAPE_WORDS[shape]}, con`;
  return { ...made, message: `${made.message} ${form} ${what}.${asked && asked !== shape ? ` Ojo: pediste en ${asked}${shape === "rectangular" || shape === "otra" ? "" : ` y queda en ${shape}`}.` : ""}` };
}

function createBlock(world: World, roomId: string, t: string): CommandResult {
  const room = getRoom(world, roomId);
  const dims = parseDims(t);
  const closesCorner = /recort|esquina cerrada|cierra la esquina|en l\b|forma de l\b/.test(t);
  const low = /muro bajo|medio muro|murete|poyo/.test(t);
  const name = closesCorner ? "Esquina cerrada" : /buitron/.test(t) ? "Buitrón" : /ducto/.test(t) ? "Ducto" : /chimenea/.test(t) ? "Chimenea" : /mocheta/.test(t) ? "Mocheta" : low ? "Muro bajo" : /macizo/.test(t) ? "Macizo" : "Columna";
  const def = closesCorner ? [1000, 1000] : low ? [1500, 120] : [300, 300];
  const [width, depth] = [dims?.[0] ?? def[0], dims?.[1] ?? def[1]];
  const height = dims?.[2] ?? lengthAfter(t, "alto|altura") ?? (low ? 900 : undefined);
  const dist = wallDistances(t);
  // "recorte de 2 x 1 al centro del muro norte", "recorte de 1,5 x 1 en el muro sur a 1 m de la izquierda": pegado a un solo muro.
  // Si la frase da la distancia a un muro del otro eje ("a 0 del muro oeste"), va ahí, como siempre.
  const sideM = /recort/.test(t) && !CORNER_WORD.test(t) ? t.match(/muro (norte|sur|este|oriente|oeste|occidente)\b/) : null;
  const sideWall = sideM ? WALL_WORD[sideM[1]] : undefined;
  const placed = sideWall === "north" || sideWall === "south" ? dist.west !== undefined || dist.east !== undefined : dist.north !== undefined || dist.south !== undefined;
  const side = sideM && !placed ? sideM : null;
  if (side) {
    // Las medidas son las del recorte: "habitación … de 5 x 4 con un recorte de 2 x 1 …" usa las segundas.
    const [cw, cd] = parseDims(t.slice(t.search(/recort/))) ?? [width, depth];
    const at = cutoutOnWall(room, WALL_WORD[side[1]], cw, cd, parseAnchor(t));
    const b = addCutout(world, room.id, at);
    return { ok: true, understood: true, select: { kind: "block", roomId: room.id, blockId: b.id }, message: `${b.name} de ${cw} x ${cd} mm ${onWallWords(room, WALL_WORD[side[1]], b)}. ${shapeNote(room)}` };
  }
  if (closesCorner && (dist.north === undefined && dist.south === undefined || dist.west === undefined && dist.east === undefined)) return fail('Dime cuál esquina se cierra: "recorta la esquina noreste 2 x 1,5 m". Las esquinas son noroeste, noreste, suroeste y sureste.');
  const at = blockPosition(room, width, depth, dist);
  // Un recorte a toda altura pegado a un muro sigue además sus reglas: no tapa la puerta de la vecina ni parte la habitación.
  if (closesCorner && height === undefined && blockWalls(room, { ...at, width, depth }).length && !blockProblem(room, { id: "nuevo", name, ...at, width, depth }, room.blocks ?? [])) {
    const problem = cutoutProblem(world, room.id, { ...at, width, depth });
    if (problem) return fail(problem);
  }
  const b = addBlock(world, room.id, { name, width, depth, height, ...at });
  const area = (room.width * room.depth - (room.blocks ?? []).reduce((a, x) => a + x.width * x.depth, 0)) / 1e6;
  return { ok: true, understood: true, select: { kind: "block", roomId: room.id, blockId: b.id }, message: `${b.name} de ${width} x ${depth} mm${b.height ? `, alto ${b.height} mm` : ", hasta el techo"}, ${blockWhere(room, b)}. ${room.name} queda con ${area.toFixed(1).replace(".", ",")} m² de piso.` };
}

function blockCommand(world: World, sel: Extract<Selection, { kind: "block" }>, t: string): CommandResult {
  const room = getRoom(world, sel.roomId);
  const b = room.blocks?.find((x) => x.id === sel.blockId);
  if (!b) return fail(`No existe "${sel.blockId}" en ${room.name}.`);
  const done = (message: string): CommandResult => ({ ok: true, understood: true, select: sel, message });
  if (DELETE.test(t)) {
    removeBlock(world, room.id, b.id);
    return { ok: true, understood: true, select: { kind: "room", roomId: room.id }, message: `${b.name}: ya no está en ${room.name}.` };
  }
  const L = firstLength(t), dims = parseDims(t);
  // Un muro interior: "largo 2,5 m" lo alarga desde el extremo que no toca un muro; "grosor 15 cm" lo engruesa desde su cara oeste o norte.
  if (b.kind === "wall") {
    const ns = b.depth > b.width, long = lengthAfter(t, "largo|longitud"), thick = lengthAfter(t, "grosor|espesor");
    if (long !== undefined || thick !== undefined) {
      const stuckEnd = blockWalls(room, b).filter((w) => (ns ? w === "south" : w === "east"));
      const fromEnd = stuckEnd.length > 0 && !blockWalls(room, b).includes(ns ? "north" : "west");
      const patch = ns ? { ...(long !== undefined ? { depth: long, ...(fromEnd ? { z: room.depth - long } : {}) } : {}), ...(thick !== undefined ? { width: thick } : {}) }
        : { ...(long !== undefined ? { width: long, ...(fromEnd ? { x: room.width - long } : {}) } : {}), ...(thick !== undefined ? { depth: thick } : {}) };
      if ((long ?? 300) < 300) return fail(`Un muro interior mide al menos 300 mm de largo.`);
      updateBlock(world, room.id, b.id, patch);
      return done(`${b.name}: ${ns ? b.depth : b.width} mm de largo y ${ns ? b.width : b.depth} de grosor, ${blockWhere(room, b)}.`);
    }
  }
  if (/hasta el techo|altura completa|toda la altura/.test(t)) { updateBlock(world, room.id, b.id, { height: null }); return done(`${b.name}: hasta el techo.`); }
  const h = lengthAfter(t, "alto|altura");
  if (h !== undefined) { updateBlock(world, room.id, b.id, { height: h }); return done(`${b.name}: alto ${b.height ?? room.height} mm.`); }
  if (dims) {
    // Al cambiar de tamaño se queda pegada a los muros que ya tocaba.
    const x = b.x + b.width >= room.width && b.x > 0 ? room.width - dims[0] : b.x, z = b.z + b.depth >= room.depth && b.z > 0 ? room.depth - dims[1] : b.z;
    updateBlock(world, room.id, b.id, { width: dims[0], depth: dims[1], x, z, ...(dims[2] ? { height: dims[2] } : {}) });
    return done(`${b.name}: ${b.width} x ${b.depth} mm, ${blockWhere(room, b)}.`);
  }
  const w = lengthAfter(t, "ancho"), d = lengthAfter(t, "fondo|profundidad|largo");
  if (w !== undefined || d !== undefined) { updateBlock(world, room.id, b.id, { ...(w !== undefined ? { width: w } : {}), ...(d !== undefined ? { depth: d } : {}) }); return done(`${b.name}: ${b.width} x ${b.depth} mm.`); }
  const dist = wallDistances(t);
  if (Object.keys(dist).length || /centr/.test(t)) {
    updateBlock(world, room.id, b.id, blockPosition(room, b.width, b.depth, dist, /centr/.test(t) ? undefined : { x: b.x, z: b.z }));
    return done(`${b.name}: ${blockWhere(room, b)}.`);
  }
  const dir = t.match(/\b(?:al|hacia el|para el) (norte|sur|este|oriente|oeste|occidente)\b/);
  if (L !== undefined && dir) {
    const to = WALL_WORD[dir[1]];
    updateBlock(world, room.id, b.id, to === "north" ? { z: b.z - L } : to === "south" ? { z: b.z + L } : to === "west" ? { x: b.x - L } : { x: b.x + L });
    return done(`${b.name}: ${blockWhere(room, b)}.`);
  }
  return unknown('En una columna o esquina cerrada puedes: "muévela 20 cm al este", "a 1 m del muro norte", "40 x 60", "alto 1 m", "hasta el techo", "quítala".');
}

// ---------- Puertas: bisagra y sentido ----------

/** La frase empieza pidiendo una puerta: "puerta de 80 x 205…", "pon una puerta…", "agrega otra puerta corrediza…". */
const DOOR_LEAD = /^(?:(?:pon|ponme|agrega|anade|crea|haz|hazme|quiero|necesito|abre|abreme)(?:me)? )?(?:(?:una|la|otra|nueva) )?puerta\b/;

/** Lo que una frase dice de la bisagra y del sentido de una puerta, y la frase sin esas palabras. */
interface DoorWords {
  hinge?: DoorHinge | "flip";
  swing?: DoorSwing | "flip";
  /** "que abra hacia el baño": el nombre de una habitación, tal como se escribió (sin tildes). */
  toward?: string;
  /** "hacia la cocina", sin el verbo: solo vale si nombra una de las dos habitaciones. */
  bare?: boolean;
  said: boolean;
  rest: string;
}

function doorWords(t: string): DoorWords {
  const out: DoorWords = { said: false, rest: t };
  const cut = (re: RegExp) => { out.rest = out.rest.replace(re, " ").replace(/\s+/g, " ").trim(); };
  // La bisagra: con su lado ("bisagra a la derecha", "con bisagra a la izquierda", "la bisagra al otro lado") o con un verbo que la cambia
  // ("cambia la bisagra", "pásale la bisagra de lado"). "bisagra" sola no dice nada.
  // También "bisagra derecha", "bisagra del lado derecho", "la bisagra va a la derecha", "que la bisagra quede a la izquierda".
  const hingeSide = /\b(?:(?:con|y|la|de|cambia(?:le)?|cambiar|pasa(?:le)?|pon(?:le)?|mueve(?:le)?)(?: (?:la|el|las|los|de))? )?bisagras?(?: (?:va|vaya|queda|quede|este|esta))?(?: (?:de|del) lado)?(?: (?:a la|al|hacia la|del lado|en la|por la|a|al lado|para la|para el))? (derech[ao]|izquierd[ao]|otro lado)\b/;
  const hingeVerb = /\b(?:que )?(?:cambia(?:le)?|cambiar|pasa(?:le)?|voltea(?:le)?|invierte)(?: (?:de lado|el lado))? (?:la |las |de )?bisagras?(?: de lado)?\b/;
  const h = out.rest.match(hingeSide);
  if (h) {
    out.hinge = h[1].startsWith("derech") ? "right" : h[1].startsWith("izquierd") ? "left" : "flip";
    cut(hingeSide);
  } else if (hingeVerb.test(out.rest)) {
    out.hinge = "flip";
    cut(hingeVerb);
  } else if (/\b(?:cambia(?:le)?|cambiar|cambiale) (?:el|de) lado\b|\bvoltea(?:la|r|rla)?\b/.test(out.rest)) {
    out.hinge = "flip";
    cut(/\b(?:(?:que )?(?:cambia(?:le)?|cambiar|cambiale) (?:el|de) lado|voltea(?:la|r|rla)?)\b/);
  }
  const slide = /\b(?:(?:que sea|hazla|ponla|haz que sea|volver|vuelve) )?(?:de correr|corredizas?|correderas?)\b/;
  const turn = /\b(?:(?:que sea|hazla|ponla) )?batiente\b|\bque (?:vuelva a )?gire\b|\bque abra girando\b/;
  const verb = String.raw`(?:(?:que )?(?:abra|abre|abran|abrir|abrela|abrirla|que se abra|se abra)\s?)?`;
  const outward = new RegExp(String.raw`\b${verb}(?:hacia|para|pa) ?(?:a ?fuera|fuera|el exterior|la calle)\b`);
  const inward = new RegExp(String.raw`\b${verb}(?:hacia|para|pa) ?(?:a ?dentro|dentro|el interior)\b`);
  const flip = new RegExp(String.raw`\b${verb}(?:hacia|para|al|del|por) (?:el )?otro lado\b|\b${verb}al reves\b|\b(?:invierte|cambia|cambiale) el sentido\b`);
  // "que abra hacia el baño", o "hacia la cocina" sola. Sin el verbo, el nombre tiene que ser el de una habitación (lo mira doorSideFrom).
  const toward = /(?:\b(?:que )?(?:abra|abre|abran|abrir|abrela|abrirla|se abra)\s(?:hacia|para|a)|^(hacia)) (?:el |la |los |las |mi )?([a-z0-9][a-z0-9 ]*?)\s*$/;
  if (slide.test(out.rest)) { out.swing = "slide"; cut(slide); }
  else if (turn.test(out.rest)) { out.swing = "in"; cut(turn); }
  else if (outward.test(out.rest)) { out.swing = "out"; cut(outward); }
  else if (inward.test(out.rest)) { out.swing = "in"; cut(inward); }
  else if (flip.test(out.rest)) { out.swing = "flip"; cut(flip); }
  else {
    const m = out.rest.match(toward);
    if (m) { out.toward = m[2].trim(); out.bare = !!m[1]; cut(toward); }
  }
  // "la bisagra al otro lado" ya se leyó como bisagra; "que sea" o "que" sueltos que queden no dicen nada.
  out.rest = out.rest.replace(/\b(?:que sea|que|y)\s*$/, "").trim();
  out.said = out.hinge !== undefined || out.swing !== undefined || out.toward !== undefined;
  return out;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * La bisagra y el sentido que quedan en una puerta de `room` (la que la guarda) en el tramo dado, según lo que se dijo, partiendo de `now`.
 * Nombrar una habitación la deja abriendo hacia ella: la dueña es "in"; la del otro lado, "out". Devuelve el motivo si no se puede.
 */
function doorSideFrom(world: World, room: Room, at: { wall: WallSide; offset: number; width: number }, said: DoorWords, now: Pick<Opening, "hinge" | "swing">): Pick<Opening, "hinge" | "swing"> | string {
  const out: Pick<Opening, "hinge" | "swing"> = {};
  if (said.hinge) out.hinge = said.hinge === "flip" ? (doorHinge(now) === "left" ? "right" : "left") : said.hinge;
  if (said.swing === "flip") {
    if (doorSwing(now) === "slide") return 'Es corrediza: no abre hacia ningún lado. Di "que gire" para que vuelva a abrir girando.';
    out.swing = doorSwing(now) === "in" ? "out" : "in";
  } else if (said.swing) out.swing = said.swing;
  if (said.toward) {
    const [a, b] = openingAxisSpan(room, at.wall, at.offset, at.width);
    const other = neighborAcross(world, room, at.wall, a, b)?.room;
    // La que mejor coincide: el nombre exacto; si no, el nombre más largo dicho en la frase; si no, la frase dentro del nombre.
    // Así "hacia la sala de estar" no se queda en "Sala". Si las dos coinciden igual, se pregunta.
    const name = said.toward;
    const fit = (r?: Room) => { if (!r) return 0; const n = norm(r.name); return n === name ? 10000 : name.includes(n) ? 1000 + n.length : n.includes(name) ? 1 : 0; };
    const mine = fit(room), theirs = fit(other);
    if (mine > theirs) out.swing = "in";
    else if (theirs > mine) out.swing = "out";
    else return `Esa puerta da a ${room.name}${other ? ` y a ${other.name}` : " y al exterior"}: di "que abra hacia ${other ? other.name : "afuera"}" o "que abra hacia ${room.name}".`;
  }
  return out;
}

function openingCommand(world: World, sel: Extract<Selection, { kind: "opening" }>, t: string): CommandResult {
  const room = getRoom(world, sel.roomId);
  const o = room.openings.find((x) => x.id === sel.openingId);
  if (!o) return fail(`No existe la abertura "${sel.openingId}".`);
  const len = wallLength(room, o.wall);
  const L = firstLength(t);
  const what = o.type === "window" ? "Ventana" : o.type === "door" ? "Puerta" : "Paso";
  const done = (message: string): CommandResult => ({ ok: true, understood: true, select: sel, message });

  if (DELETE.test(t)) { removeOpening(world, room.id, o.id); return { ok: true, understood: true, select: { kind: "wall", roomId: room.id, wall: o.wall }, message: `${what} quitada del ${WALL_NAMES[o.wall]}.` }; }
  // Bisagra y sentido: "que abra hacia afuera", "bisagra a la derecha", "cambia la bisagra", "corrediza", "que gire".
  const door = doorWords(t);
  // "hacia el …" sin el verbo y sin nombrar una habitación de la casa no es de la puerta: sigue su camino.
  const bareMiss = door.bare && !door.hinge && !door.swing && !world.rooms.some((r) => norm(r.name) === door.toward || norm(r.name).includes(door.toward!) || door.toward!.includes(norm(r.name)));
  // "que la puerta abra hacia afuera", "quiero que abra hacia afuera": lo que sobra no dice nada más.
  const alone = !door.rest.replace(/\b(?:la|el|puerta|por favor|que|quiero|quisiera|necesito)\b/g, "").trim();
  if (door.said && !bareMiss && (alone || o.type === "door")) {
    if (o.type !== "door") return fail(`Solo las puertas abren: ${o.type === "window" ? "una ventana" : "un paso"} no tiene bisagra ni sentido de giro.`);
    if (alone) {
      const side = doorSideFrom(world, room, o, door, o);
      if (typeof side === "string") return fail(side);
      updateOpening(world, room.id, o.id, side);
      return done(describeDoor(world, room.id, o.id));
    }
    // "hazla corrediza de 90 x 210": primero lo demás (la medida, el sitio) y luego el lado; si una parte no se puede, no cambia nada.
    const before = { ...o };
    const res = openingCommand(world, sel, door.rest);
    if (!res.ok) return res;
    const now = room.openings.find((x) => x.id === o.id)!;
    const side = doorSideFrom(world, room, now, door, now);
    if (typeof side === "string") { Object.assign(now, before); return fail(side); }
    updateOpening(world, room.id, o.id, side);
    return done(`${res.message} ${describeDoor(world, room.id, o.id)}`);
  }
  const sill = lengthAfter(t, "antepecho|alfeizar");
  if (sill !== undefined) { updateOpening(world, room.id, o.id, { sill }); return done(`${what}: antepecho ${sill} mm.`); }
  const dims = parseDims(t);
  if (dims) { updateOpening(world, room.id, o.id, { width: dims[0], height: dims[1] }); return done(`${what}: ${dims[0]} x ${dims[1]} mm.`); }
  const anchor = parseAnchor(t);
  if (anchor) { const offset = offsetFor(anchor, len, o.width); updateOpening(world, room.id, o.id, { offset }); return done(`${what}: ${describeAnchor(anchor, offset)}.`); }
  if (L !== undefined && /muev|corre|desplaza/.test(t) && /derecha|izquierda/.test(t)) {
    const offset = o.offset + (/derecha/.test(t) ? L : -L);
    updateOpening(world, room.id, o.id, { offset });
    return done(`${what}: a ${offset} mm de la izquierda.`);
  }
  if (L !== undefined && /ancho|ensanch|angost/.test(t)) {
    const width = /ensanch|\bmas ancha?/.test(t) ? o.width + L : /angost|\bmas angosta?/.test(t) ? o.width - L : L;
    updateOpening(world, room.id, o.id, { width });
    return done(`${what}: ancho ${width} mm.`);
  }
  if (L !== undefined && /alto|altura/.test(t)) { updateOpening(world, room.id, o.id, { height: L }); return done(`${what}: alto ${L} mm.`); }
  return unknown(o.type === "door" ? 'En una puerta puedes: "que abra hacia afuera", "bisagra a la derecha", "cambia la bisagra", "corrediza", "a 1,5 m de la derecha", "muévela 20 cm a la izquierda", "90 x 210", "céntrala", "quítala".' : 'En una puerta o ventana puedes: "a 1,5 m de la derecha", "muévela 20 cm a la izquierda", "90 x 210", "ancho 90", "antepecho 110", "céntrala", "quítala".');
}

/** "llámala Estudio", "nombre Cocina", "renómbrala Baño social": el resto de la frase, tal como se escribió, es el nombre. */
const RENAME = /^(?:llamala|llamalo|renombrala|renombralo|ponle(?: de| por)? nombre|cambiale el nombre a|que se llame|ahora se llama|se llama|nombre|nombrala|nombralo)(?: :|:)? (.+)$/;

/** Quita el punto final y las comillas que encierran todo el nombre; las de dentro se quedan. */
function unquote(s: string): string {
  let out = s.trim().replace(/[.!]+$/, "").trim();
  for (const [open, close] of [['"', '"'], ["'", "'"], ["“", "”"], ["«", "»"]]) {
    if (out.length > 1 && out.startsWith(open) && out.endsWith(close) && !out.slice(1, -1).includes(close)) { out = out.slice(1, -1).trim(); break; }
  }
  return out;
}

function renameRoom(world: World, sel: Extract<Selection, { kind: "room" }>, t: string, raw: string): CommandResult | null {
  const m = t.match(RENAME);
  if (!m) return null;
  const room = getRoom(world, sel.roomId);
  const skip = t.slice(0, t.length - m[1].length).trim().split(" ").length;
  // "nombre" suelto también empieza frases de mueble ("nombre del mueble", "nombre Alacena"): esas siguen su camino.
  if (/^nombre /.test(t) && (/^(de|del|la|el|los|las) /.test(m[1]) || FURNITURE.test(m[1]))) return null;
  const name = unquote(raw.trim().split(/\s+/).slice(skip).join(" "));
  if (!name) return fail('Dime el nombre: "llámala Estudio".');
  if (name.length > 60) return fail("Ese nombre es muy largo: usa uno de hasta 60 letras.");
  const nice = name.charAt(0).toUpperCase() + name.slice(1);
  if (norm(nice) === norm(room.name)) return { ok: true, understood: true, select: sel, message: `${room.name} ya se llama así.` };
  const other = world.rooms.find((r) => r.id !== room.id && norm(r.name) === norm(nice));
  if (other) return fail(`Ya hay una habitación que se llama ${other.name}. Escoge otro nombre.`);
  const before = room.name;
  room.name = nice;
  return { ok: true, understood: true, select: sel, message: `${before} ahora se llama ${nice}.` };
}

function roomCommand(world: World, sel: Extract<Selection, { kind: "room" }>, t: string, raw = t): CommandResult {
  const room = getRoom(world, sel.roomId);
  const done = (message: string): CommandResult => ({ ok: true, understood: true, select: sel, message });
  const renamed = renameRoom(world, sel, t, raw);
  if (renamed) return renamed;
  // Trasladarla entera: "mueve la habitación 1 m al este", "muévela 50 cm al sur", "muévela con sus vecinas 2 m al norte", "mueve toda la casa 1 m al oeste".
  const moved = roomMoveCommand(world, room.id, t);
  if (moved) return moved;
  // Un muro interior suelto: "muro interior de 2 m desde el muro norte a 1,5 m del muro oeste", "tabique de 2,4 m a 1 m del muro sur desde el muro este".
  if (INNER_WALL.test(t) && !DELETE.test(t)) return createInnerWall(world, room.id, t);
  const dims = parseDims(t);

  // Electricidad: luces en el techo y tomas repartidas por los muros libres.
  if (/repart|distribu|automatic/.test(t) && /tomas?|enchufes?|tomacorrientes?/.test(t)) {
    const made = spreadOutlets(world, room.id);
    if (!made.length) return fail(`No encontré tramos de muro libres en ${room.name} donde haga falta otra toma.`);
    return done(`${made.length} toma(s) repartidas en ${room.name} a ${POINT_HEIGHT.outlet} mm del piso: ${made.map((m) => `${WALL_NAMES[m.wall!]} a ${m.offset}`).join("; ")}. Así ningún punto de muro libre queda a más de 1,8 m de una toma.${isWetRoom(room) ? " Es zona húmeda: salen con protección GFCI." : ""}`);
  }
  // La orden "cocina" pide un muro. Lo que solo nombra el cuarto sigue su camino: "luces de cocina", "mesa de tubo para cocina", "piso de cocina", "cocina alto 2,6 m", "tomas de cocina", "agranda la cocina".
  // "cocina en L" tampoco es una esquina cerrada ni pide medidas del cuarto: se lee sin esas palabras.
  const k = withoutCorner(t);
  if (asksForKitchen(k) && !parseDims(k) && !LIGHT.test(k) && !BLOCK.test(k) && !(METAL.test(k) && FRAME_WORD.test(k)) && !/\b(piso|enchape|baldosas?|ceramica|porcelanato|junta)\b/.test(k.replace(/estufa de piso/g, "")) && lengthAfter(k, "alto|altura|techo|ancho|largo|fondo|profundidad|grosor|espesor") === undefined) return fail('La cocina se arma sobre un muro: haz clic en el muro y escribe "cocina" o "cocina con nevera y lavavajillas".');
  if (applianceIn(t) && !/\bpuntos? de\b/.test(t) && !ELECTRIC.test(t) && !DELETE.test(t) && !FURNITURE.test(t) && !(METAL.test(t) && FRAME_WORD.test(t))) return fail('Los electrodomésticos van contra un muro: haz clic en el muro y escribe "nevera a 10 cm de la derecha", "lavadora" o "estufa de 76 x 90 x 60".');
  if (SERVICE.test(t) && !ELECTRIC.test(t) && !DELETE.test(t) && !FURNITURE.test(t) && !/\b(piso|baldosa|ceramica|porcelanato)\b/.test(t) && !(METAL.test(t) && FRAME_WORD.test(t))) return fail('Los puntos de agua, desagüe y gas van en un muro: haz clic en el muro y escribe "punto de lavaplatos a 1 m de la izquierda", "punto de lavadora", "punto de gas" o "desagüe a 50 cm de la derecha".');
  if (ELECTRIC.test(t) && !DELETE.test(t)) return fail('Las tomas y los interruptores van en un muro: haz clic en el muro y escribe "toma a 1 m de la izquierda" o "interruptor". Para repartirlas solas: "reparte las tomas".');
  if (LIGHT.test(t) && !DELETE.test(t) && !/\bluz de \d/.test(t)) return createLights(world, room.id, t);

  // Columnas, buitrones, muros bajos y esquinas cerradas (habitación en L).
  if (BLOCK.test(t) && !DELETE.test(t)) return createBlock(world, room.id, t);

  // Un mueble pedido con la habitación seleccionada va suelto en el centro, salvo que se nombre un muro.
  if (!/\b(piso|enchape|baldosa|baldosas|ceramica|porcelanato)\b/.test(t) && (FURNITURE.test(t) || (METAL.test(t) && FRAME_WORD.test(t)))) {
    const wall = parseWall(t);
    return wallCommand(world, { kind: "wall", roomId: room.id, wall: wall ?? "north" }, wall || parseGap(t) !== undefined ? t : `${t} en el centro del cuarto`, false);
  }

  // Piso: "piso de porcelanato 60 x 60", "cerámica 45 x 45 trabada", "junta 2", "quita el piso"
  if (/\b(piso|enchape|baldosa|baldosas|ceramica|porcelanato|junta|trabad[oa]|traba)\b/.test(t)) {
    if (DELETE.test(t)) { room.floor = undefined; return done(`${room.name}: sin piso.`); }
    const jointMatch = t.match(new RegExp(`junta(?: de)? ${NUM} ?(mm|cm)?`));
    const patch: Partial<FloorSpec> = {};
    if (/porcelanato/.test(t)) patch.material = "porcelain"; else if (/ceramica/.test(t)) patch.material = "ceramic";
    if (dims) { patch.tileWidth = dims[0]; patch.tileLength = dims[1]; }
    if (jointMatch) patch.joint = jointMatch[2] === "cm" ? Math.round(Number(jointMatch[1]) * 10) : Math.round(Number(jointMatch[1]));
    if (/trabad[oa]|traba\b|ladrillo|intercalad[oa]/.test(t)) { patch.pattern = "brick"; patch.brickOffset = /tercio|1\/3/.test(t) ? 1 / 3 : 0.5; }
    if (/\brect[oa]\b|en linea|alinead[oa]/.test(t)) patch.pattern = "straight";
    if (/esquina/.test(t)) patch.start = "corner"; else if (/centrad[oa]|al centro|desde el centro/.test(t)) patch.start = "center";
    if (!room.floor && !dims) return fail('Dime el tamaño de la pieza: "piso de porcelanato 60 x 60".');
    const spec = room.floor ? { ...room.floor, ...patch } : defaultFloorSpec(patch);
    const plan = planFloor(room, spec);
    room.floor = spec;
    return done(`${room.name}: piso de ${spec.material === "porcelain" ? "porcelanato" : "cerámica"} ${spec.tileWidth} x ${spec.tileLength} mm, junta ${spec.joint} mm, ${spec.pattern === "brick" ? "trabado" : "recto"}. Necesitas ${plan.tilesToBuy} piezas (${String(Number((plan.tilesToBuy * spec.tileWidth * spec.tileLength / 1e6).toFixed(1))).replace(".", ",")} m², reserva del ${plan.reservePct} % incluida), ${plan.adhesive.bags25} saco(s) de pega ${plan.adhesive.type} y ${plan.grout.bags2} bolsa(s) de boquilla.`);
  }

  if (dims && !/puerta|ventana/.test(t)) {
    updateRoom(world, room.id, { width: dims[0], depth: dims[1], ...(dims[2] ? { height: dims[2] } : {}) });
    return done(`${room.name}: ${room.width} x ${room.depth} x ${room.height} mm.`);
  }
  const height = lengthAfter(t, "alto|altura|techo");
  if (height !== undefined) { updateRoom(world, room.id, { height }); return done(`${room.name}: altura ${height} mm.`); }
  const width = lengthAfter(t, "ancho");
  if (width !== undefined) { updateRoom(world, room.id, { width }); return done(`${room.name}: ancho ${width} mm.`); }
  const depth = lengthAfter(t, "largo|fondo|profundidad");
  if (depth !== undefined) { updateRoom(world, room.id, { depth }); return done(`${room.name}: fondo ${depth} mm.`); }
  const thickness = lengthAfter(t, "grosor|espesor");
  if (thickness !== undefined) { updateRoom(world, room.id, { wallThickness: { north: thickness, east: thickness, south: thickness, west: thickness } }); return done(`${room.name}: muros de ${thickness} mm.`); }
  return unknown('En una habitación puedes: "piso de porcelanato 60 x 60", "piso de cerámica 45 x 45 trabado", "junta 2", "3,6 x 3,2 m", "alto 2,6 m", "grosor 15 cm". Para puertas, ventanas y muebles, selecciona el muro.');
}

/** Nombre de la habitación tal como lo escribió el usuario (con tildes y eñes), sin las palabras de relleno. */
function roomNameFrom(raw: string): string {
  const FILLER = /^(agrega|anade|crea|nuev[ao]|pon|un|una|habitacion|cuarto|pieza|recinto|espacio|llamad[ao]|de|del|la|el)$/;
  const STOP = /^(al|a|hacia|en|norte|sur|este|oriente|oeste|occidente|derecha|izquierda|arriba|abajo|junto|pegad[ao]|lado)$/;
  const words: string[] = [];
  for (const w of raw.trim().split(/\s+/)) {
    const n = norm(w).replace(/[^a-z0-9]/g, "");
    if (/\d/.test(n) || STOP.test(n)) break;
    if (n && !FILLER.test(n)) words.push(w.replace(/[,.;:]/g, ""));
  }
  const name = words.join(" ");
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : "";
}

function worldCommand(world: World, t: string, raw: string): CommandResult {
  // "mueve toda la casa 1 m al oeste" también sin nada seleccionado.
  if (world.rooms.length && /\b(?:toda la casa|la casa entera)\b/.test(t)) { const moved = roomMoveCommand(world, world.rooms[0].id, t); if (moved) return moved; }
  // "habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5": con sus recortes.
  const shaped = shapedRoomCommand(world, t, raw);
  if (shaped) return shaped;
  return createRoomFrom(world, t, raw);
}

function createRoomFrom(world: World, t: string, raw: string): CommandResult {
  const dims = parseDims(t);
  if (!dims) return unknown('Sin nada seleccionado puedes crear una habitación: "cocina de 2,8 x 2,4 m", "baño de 1,5 x 2,2 al este de la cocina" o "habitación Estudio de 3 x 3 x 2,6 m". Para lo demás, haz clic en un muro, un mueble o una abertura.');
  const name = roomNameFrom(raw) || `Habitación ${world.rooms.length + 1}`;
  // "cocina de 2,8 x 2,4 al este de la sala": comparte muro con una habitación existente.
  const rel = t.match(/\b(?:al|a la|hacia el|en el) (norte|sur|este|oriente|oeste|occidente|derecha|izquierda)(?: de(?:l| la| el)?)? ([a-z][a-z0-9 ]*?)(?=,|$| desplazad[ao]| corrid[ao]| de \d)/) ?? t.match(/\b(arriba|abajo|junto|pegad[ao]|al lado)(?: de| a)(?:l| la| el)? ([a-z][a-z0-9 ]*?)(?=,|$| desplazad[ao]| corrid[ao]| de \d)/);
  if (rel) {
    const side: WallSide = /norte|arriba/.test(rel[1]) ? "north" : /sur|abajo/.test(rel[1]) ? "south" : /oeste|occidente|izquierda/.test(rel[1]) ? "west" : "east";
    const wanted = rel[2].trim();
    const base = world.rooms.find((r) => norm(r.name) === wanted) ?? world.rooms.find((r) => norm(r.name).includes(wanted) || wanted.includes(norm(r.name)));
    if (!base) return fail(`No encuentro la habitación "${rel[2].trim()}". Tienes: ${world.rooms.map((r) => r.name).join(", ") || "ninguna"}.`);
    const shift = lengthAfter(t, "desplazad[ao]|corrid[ao]") ?? 0;
    const roomName = roomNameFrom(raw) || `Habitación ${world.rooms.length + 1}`;
    const room = attachRoom(world, { name: roomName, width: dims[0], depth: dims[1], height: dims[2] ?? base.height, to: base.id, side, shift });
    return { ok: true, understood: true, select: { kind: "room", roomId: room.id }, message: `${room.name}: ${room.width} x ${room.depth} x ${room.height} mm, al ${WALL_NAMES[side].replace("muro ", "")} de ${base.name}, compartiendo su ${WALL_NAMES[side]}.` };
  }
  // La nueva habitación se ubica a la derecha de las existentes, dejando el grosor de ambos muros.
  const right = world.rooms.reduce((x, r) => Math.max(x, r.origin[0] + r.width + r.wallThickness.east), -150);
  const room = addRoom(world, { name, width: dims[0], depth: dims[1], height: dims[2] ?? 2400, origin: [world.rooms.length ? right + 150 : 0, 0] });
  return { ok: true, understood: true, select: { kind: "room", roomId: room.id }, message: `${room.name}: ${room.width} x ${room.depth} x ${room.height} mm.` };
}
