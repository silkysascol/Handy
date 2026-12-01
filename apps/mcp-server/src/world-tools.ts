import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addCutout,
  addInnerWall,
  cutoutProblem,
  describeRoomMove,
  innerWallProblem,
  moveRoom,
  roomOutline,
  roomShape,
  SHAPE_WORDS,
  splitWallNote,
  addOpening,
  addRoom,
  describeDoor,
  describeDrawnRoom,
  drawRoom,
  previewRoom,
  updateOpening,
  activeProviders,
  addBlock,
  APPLIANCES,
  buildKitchen,
  describeKitchen,
  planKitchen,
  addFixture,
  FIXTURES,
  compassName,
  REFERENCE_DAYS,
  setSite,
  sunPosition,
  sunReport,
  sunSummary,
  addPoint,
  describeElectrical,
  drillBands,
  electricalTakeoff,
  spreadOutlets,
  getRoom,
  removeBlock,
  roomArea,
  assemblyHtml,
  attachRoom,
  buildAssemblyPlan,
  buildCutPlan,
  createPriceBook,
  drillSheets,
  isPriceBook,
  needKey,
  parseNeedKey,
  priceAgeDays,
  removePrice,
  rotateItem,
  setPrice,
  type PriceBook,
  countertopRuns,
  cutlistCsv,
  cutoutText,
  cutSheetHtml,
  checkWorld,
  itemModel,
  planBars,
  createWorld,
  describeWorld,
  describePlan,
  describeWallMove,
  moveWall,
  planSvg,
  exportGltf,
  freeWallRuns,
  mergedModel,
  placeCabinet,
  planFloor,
  quoteWorld,
  removeItem,
  runCommand,
  updateItem,
  droppedCutoutsNote,
  type Selection,
  WALL_NAMES,
  type PriceProvider,
  type World,
} from "@handy/core";

/** Dónde vive el mundo del usuario. Cambiable con HANDY_WORLD=/ruta/mi-casa.world.json */
export const defaultWorldPath = (): string => resolve(process.env.HANDY_WORLD ?? join(homedir(), ".handy", "mundo.world.json"));

export class WorldStore {
  constructor(readonly path: string = defaultWorldPath()) {}
  exists(): boolean { return existsSync(this.path); }
  load(): World {
    if (!this.exists()) throw new Error(`Aún no hay un mundo en ${this.path}. Crea uno con world_create.`);
    return JSON.parse(readFileSync(this.path, "utf8")) as World;
  }
  save(world: World): void {
    world.updatedAt = new Date().toISOString();
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(world, null, 2) + "\n");
  }
}

/** Dónde viven los precios propios: junto al mundo, o donde diga HANDY_PRICES. */
export class PriceStore {
  constructor(readonly path: string) {}
  static beside(world: WorldStore): PriceStore { return new PriceStore(resolve(process.env.HANDY_PRICES ?? join(dirname(world.path), "precios.json"))); }
  load(): PriceBook {
    if (!existsSync(this.path)) return createPriceBook();
    const book: unknown = JSON.parse(readFileSync(this.path, "utf8"));
    if (!isPriceBook(book)) throw new Error(`${this.path} no es un libro de precios de Handy.`);
    return book;
  }
  save(book: PriceBook): void {
    book.updatedAt = new Date().toISOString();
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, JSON.stringify(book, null, 2) + "\n");
  }
}

const today = () => new Date().toISOString().slice(0, 10);
const UNIT: Record<string, string> = { sheet: "tablero", meter: "metro", unit: "unidad", pack: "caja" };

const wall = z.enum(["north", "east", "south", "west"]).describe("Muro: north, east, south o west");
const text = (t: string, structuredContent?: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: t }], ...(structuredContent ? { structuredContent } : {}) });

/** Los motivos del motor le hablan a la persona ("dilo con palabras", "di 'muévela con sus vecinas'"); a la IA se le dice qué parámetro usar. */
function forAi(message: string): string {
  return message
    .replace(/, o di "muévela con sus vecinas"/, ", o usa withNeighbors: true")
    .replace(/: di "muévela con sus vecinas"/, ": usa withNeighbors: true")
    .replace("Para una columna suelta, dilo con palabras.", "Para una columna suelta usa world_add_block.");
}

export function registerWorldTools(server: McpServer, providers: PriceProvider[], store: WorldStore = new WorldStore(), prices: PriceStore = PriceStore.beside(store)): void {
  server.registerTool(
    "world_create",
    {
      title: "Crear mundo",
      description: "Crea el mundo del usuario (el duplicado virtual de su casa o taller). Falla si ya existe uno, salvo que overwrite sea true. Úsalo solo si el usuario lo pide.",
      inputSchema: { name: z.string().describe('Nombre, p.ej. "Mi casa"'), overwrite: z.boolean().default(false) },
    },
    async ({ name, overwrite }) => {
      if (store.exists() && !overwrite) throw new Error(`Ya existe un mundo en ${store.path}. Usa world_describe para verlo, o overwrite: true si el usuario confirmó reemplazarlo.`);
      const world = createWorld(name);
      store.save(world);
      return text(`Mundo "${name}" creado en ${store.path}. Agrega habitaciones con world_add_room.`);
    },
  );

  server.registerTool(
    "world_describe",
    {
      title: "Describir el mundo",
      description: "Devuelve el estado actual del mundo en texto: habitaciones con medidas y muros, aberturas, muebles colocados y tramos libres de cada muro. Llámala antes de proponer o colocar algo.",
      inputSchema: {},
    },
    async () => {
      const world = store.load();
      return text(describeWorld(world), { world });
    },
  );

  server.registerTool(
    "world_add_room",
    {
      title: "Agregar habitación",
      description: "Agrega una habitación rectangular, suelta o pegada a otra con attachTo y side (comparten muro). width es el largo de los muros norte y sur (eje X), depth el de este y oeste (eje Z). origin ubica la esquina interior noroeste en el plano de la casa. Medidas en mm.",
      inputSchema: {
        name: z.string(),
        width: z.number().int().min(500).max(30000),
        depth: z.number().int().min(500).max(30000),
        height: z.number().int().min(1800).max(6000).default(2400),
        wallThickness: z.number().int().min(50).max(600).default(150).describe("Grosor de los cuatro muros; luego se puede afinar por muro"),
        originX: z.number().int().default(0),
        originZ: z.number().int().default(0),
        attachTo: z.string().optional().describe("Id de una habitación existente a la que se pega la nueva, compartiendo muro. Si viene, se ignoran originX y originZ."),
        side: wall.optional().describe("Con attachTo: lado de la habitación existente donde queda la nueva"),
        shift: z.number().int().default(0).describe("Con attachTo: desplazamiento a lo largo del muro compartido, desde su extremo oeste o norte"),
      },
    },
    async ({ name, width, depth, height, wallThickness, originX, originZ, attachTo, side, shift }) => {
      const world = store.load();
      if (attachTo && !side) throw new Error("Con attachTo indica también side (north, east, south o west).");
      const room = attachTo ? attachRoom(world, { name, width, depth, height, wallThickness, to: attachTo, side: side!, shift }) : addRoom(world, { name, width, depth, height, wallThickness, origin: [originX, originZ] });
      store.save(world);
      return text(`Habitación "${room.name}" (id: ${room.id}) agregada: ${width} x ${depth} x ${height} mm${attachTo ? `, pegada al ${WALL_NAMES[side!]} de ${attachTo}; las puertas entre las dos se ponen en ese muro` : ""}.`, { room });
    },
  );

  server.registerTool(
    "world_add_opening",
    {
      title: "Agregar puerta, ventana o paso",
      description: "Agrega una abertura a un muro. offset es la distancia en mm desde el extremo izquierdo del muro mirándolo desde dentro de la habitación.",
      inputSchema: {
        roomId: z.string(),
        wall,
        type: z.enum(["door", "window", "pass"]),
        offset: z.number().int().min(0),
        width: z.number().int().min(300).max(6000),
        height: z.number().int().min(300).max(4000),
        sill: z.number().int().min(0).optional().describe("Altura del antepecho; por defecto 1000 en ventanas y 0 en puertas"),
        hinge: z.enum(["left", "right"]).optional().describe("Solo puertas: lado de la bisagra mirando el muro desde dentro de esta habitación. Por defecto left. En una corrediza, hacia dónde corre la hoja."),
        swing: z.enum(["in", "out", "slide"]).optional().describe("Solo puertas: in abre hacia esta habitación (por defecto), out hacia la vecina o el exterior, slide es corrediza."),
      },
    },
    async ({ roomId, ...input }) => {
      const world = store.load();
      const opening = addOpening(world, roomId, input);
      store.save(world);
      return text(`Abertura ${opening.id} agregada en el ${WALL_NAMES[opening.wall]}.${opening.type === "door" ? ` ${describeDoor(world, roomId, opening.id)}` : ""}`, { opening });
    },
  );

  server.registerTool(
    "world_update_opening",
    {
      title: "Cambiar una puerta, ventana o paso",
      description: "Cambia una abertura existente: posición (offset desde la izquierda del muro mirándolo desde dentro), medidas, antepecho y, en puertas, la bisagra (hinge) y hacia dónde abre (swing). Una puerta de un muro compartido se cambia desde la habitación que la guarda (world_describe lo dice). Si no cabe, no cambia nada.",
      inputSchema: {
        roomId: z.string().describe("La habitación que guarda la abertura"),
        openingId: z.string(),
        offset: z.number().int().min(0).optional(),
        width: z.number().int().min(300).max(6000).optional(),
        height: z.number().int().min(300).max(4000).optional(),
        sill: z.number().int().min(0).optional(),
        hinge: z.enum(["left", "right"]).optional().describe("Solo puertas: lado de la bisagra mirando el muro desde dentro de roomId"),
        swing: z.enum(["in", "out", "slide"]).optional().describe("Solo puertas: in hacia roomId, out hacia la vecina o el exterior, slide corrediza"),
      },
    },
    async ({ roomId, openingId, ...patch }) => {
      const world = store.load();
      const room = getRoom(world, roomId);
      const now = room.openings.find((o) => o.id === openingId);
      if (!now) throw new Error(`No existe la abertura "${openingId}" en ${room.name}. Si es de una vecina, cámbiala desde la habitación que la guarda.`);
      const changes = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      const opening = updateOpening(world, roomId, openingId, changes);
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.code === "door-swing");
      return text(`${describeDoor(world, roomId, openingId)}${issues.length ? `\nAvisos al abrir: ${issues.map((i) => i.message).join(" ")}` : ""}`, { opening, issues });
    },
  );

  server.registerTool(
    "world_draw_room",
    {
      title: "Dibujar una habitación",
      description: "Crea una habitación rectangular dando sus caras interiores en el plano de la casa (x de oeste a este, z de norte a sur, en mm), como al dibujarla en el visor. Si un lado cae sobre la cara exterior de un muro de otra habitación (a 5 mm o menos), queda pegada y comparte ese muro, como con world_add_room y attachTo. Rechaza menos de 500 x 500 por dentro o montarse sobre otra habitación o sus muros. Con check: true solo dice qué saldría, sin crearla.",
      inputSchema: {
        x0: z.number().int(), z0: z.number().int(), x1: z.number().int(), z1: z.number().int(),
        name: z.string().optional().describe('Por defecto "Habitación N"'),
        height: z.number().int().min(1800).max(6000).optional().describe("Por defecto la de la habitación a la que queda pegada, o 2400"),
        wallThickness: z.number().int().min(50).max(600).default(150),
        check: z.boolean().default(false),
      },
    },
    async ({ x0, z0, x1, z1, name, height, wallThickness, check }) => {
      const world = store.load();
      const rect = { x0, z0, x1, z1 }, opts = { name, height, wallThickness };
      if (check) {
        const draft = previewRoom(world, rect, opts);
        return text(draft.problem ? `No se puede: ${draft.problem}` : `Se puede: ${draft.width} x ${draft.depth} mm${draft.contacts.length ? `, compartiendo ${draft.contacts.map((c) => `su ${WALL_NAMES[c.wall]} con ${c.roomName} (su ${WALL_NAMES[c.side]}, desplazada ${c.shift})`).join(" y ")}` : ", suelta"}.`, { draft });
      }
      const { room, draft } = drawRoom(world, rect, opts);
      store.save(world);
      return text(describeDrawnRoom(room, draft), { room, contacts: draft.contacts, bare: draft.bare });
    },
  );

  server.registerTool(
    "world_free_runs",
    {
      title: "Tramos libres de muro",
      description: "Lista los tramos de muro donde cabe un mueble de cierta altura, descontando puertas, ventanas que taparía y muebles existentes. Úsala para decidir dónde y de qué ancho puede ir un mueble.",
      inputSchema: {
        roomId: z.string(),
        height: z.number().int().default(900).describe("Alto del mueble a ubicar"),
        elevation: z.number().int().default(0).describe("Altura sobre el piso (muebles colgados)"),
        minLength: z.number().int().default(300),
      },
    },
    async ({ roomId, height, elevation, minLength }) => {
      const runs = freeWallRuns(store.load(), roomId, { height, elevation, minLength });
      return text(runs.map((r) => `${WALL_NAMES[r.wall]}: ${r.from}–${r.to} (${r.length} mm)`).join("\n") || "No hay tramos libres con esas condiciones.", { runs });
    },
  );

  server.registerTool(
    "world_place_cabinet",
    {
      title: "Colocar gabinete",
      description: "Coloca un gabinete con la espalda contra un muro. Devuelve los avisos del mundo tras colocarlo (colisiones al abrir, aberturas tapadas, solapes). Si hay errores, corrige con world_remove_item y vuelve a colocar.",
      inputSchema: {
        roomId: z.string(),
        wall,
        offset: z.number().int().min(0).describe("Distancia en mm desde el extremo izquierdo del muro mirándolo desde dentro"),
        elevation: z.number().int().min(0).default(0).describe("0 = apoyado en el piso; p.ej. 1500 para un mueble alto de cocina"),
        gap: z.number().int().min(0).default(0).describe("Separación en mm entre la espalda del mueble y el muro. 0 = pegado. Mayor que 0 = suelto en el cuarto (mesa, isla), mirando hacia donde mira ese muro"),
        name: z.string().optional(),
        width: z.number().int().min(100).max(3000),
        height: z.number().int().min(100).max(3000),
        depth: z.number().int().min(100).max(1000),
        shelves: z.number().int().min(0).max(20).default(0),
        doors: z.number().int().min(0).max(8).default(0).describe("Más de 2 exige 2 por cuerpo"),
        hingeSide: z.enum(["left", "right"]).optional().describe("Con una sola puerta, de qué lado van las bisagras. Por defecto, a la izquierda"),
        dividers: z.number().int().min(0).max(8).default(0).describe("Divisiones verticales: dividers + 1 cuerpos iguales"),
        drawers: z.number().int().min(0).max(10).default(0).describe("Cajones con corredera, abajo en el primer cuerpo"),
        drawerHeight: z.number().int().min(100).max(400).default(200),
        hangingBar: z.boolean().default(false).describe("Barra de colgar con maletero (closet)"),
        plinthHeight: z.number().int().min(0).max(200).default(0),
        joinery: z.enum(["confirmat", "minifix", "dowel", "pocket-screw"]).default("minifix").describe("minifix o dowel = sin tornillos a la vista"),
        boardThickness: z.number().int().min(12).max(30).default(18),
        countertop: z.boolean().default(false).describe("Cubierta sobre el mueble, en el mismo tablero; su espesor cuenta dentro de la altura total"),
        countertopOverhang: z.number().int().min(0).max(300).default(20).describe("Cuánto vuela la cubierta del frente, en mm"),
        cornerRadius: z.number().int().min(10).max(600).optional().describe("Radio de las esquinas redondeadas de la cubierta. Se corta rectangular y se redondea en casa con la plantilla del despiece"),
        roundAll: z.boolean().optional().describe("Redondear las cuatro esquinas (mueble suelto) y no solo las dos del frente. Por defecto, las cuatro si gap > 0"),
      },
    },
    async ({ roomId, wall: w, offset, elevation, gap, name, countertop, countertopOverhang, cornerRadius, roundAll, ...rest }) => {
      const world = store.load();
      const params = { ...rest, ...(countertop || cornerRadius ? { countertop: { overhang: countertopOverhang, ...(cornerRadius ? { cornerRadius, roundAll: roundAll ?? gap > 0 } : {}) } } : {}) };
      const item = placeCabinet(world, { roomId, wall: w, offset, elevation, gap, name, params });
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.itemId === item.id);
      return text(
        [`${item.name} (id: ${item.id}) colocado ${gap ? `suelto, a ${gap} mm del` : "en el"} ${WALL_NAMES[item.wall]}, de ${offset} a ${offset + params.width} mm.`, ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"),
        { item, issues },
      );
    },
  );

  server.registerTool(
    "world_place_frame",
    {
      title: "Colocar estructura de tubo",
      description: "Coloca una estructura de tubo cuadrado de acero contra un muro: una mesa o base (4 patas, marco superior e inferior, cubierta opcional) o una estantería (4 parales, un marco y un entrepaño por nivel). Calcula barras de 6 m, peso y uniones.",
      inputSchema: {
        roomId: z.string(),
        wall,
        offset: z.number().int().min(0),
        gap: z.number().int().min(0).default(0).describe("Separación en mm entre la espalda del mueble y el muro. 0 = pegado. Mayor que 0 = suelto en el cuarto (mesa, isla), mirando hacia donde mira ese muro"),
        name: z.string().optional(),
        type: z.enum(["table", "shelving"]).describe("table = mesa o base; shelving = estantería"),
        width: z.number().int().min(100).max(6000),
        height: z.number().int().min(200).max(3000),
        depth: z.number().int().min(100).max(2000),
        profileId: z.enum(["tubo-20x20x1.2", "tubo-25x25x1.5", "tubo-30x30x1.5", "tubo-40x40x1.5", "tubo-50x50x2"]).default("tubo-40x40x1.5"),
        levels: z.number().int().min(2).max(8).default(4).describe("Solo estantería"),
        top: z.boolean().default(true).describe("Cubierta o entrepaños de tablero"),
        joint: z.enum(["weld", "bolt"]).default("weld").describe("weld = soldada; bolt = atornillada con conectores, para quien no suelda"),
        cornerRadius: z.number().int().min(10).max(600).optional().describe("Solo mesa: radio de las cuatro esquinas de la cubierta"),
      },
    },
    async ({ roomId, wall: w, offset, gap, name, type, width, height, depth, profileId, levels, top, joint, cornerRadius }) => {
      const world = store.load();
      const item = placeCabinet(world, { roomId, wall: w, offset, gap, name, params: { width, height, depth }, frame: { type, profileId, top, joint, ...(type === "shelving" ? { levels } : {}), ...(cornerRadius && type === "table" ? { cornerRadius } : {}) } });
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.itemId === item.id);
      const plan = planBars(itemModel(item).bars ?? []);
      return text(
        [`${item.name} (id: ${item.id}) colocada ${gap ? `suelta, a ${gap} mm del` : "en el"} ${WALL_NAMES[item.wall]}, de ${offset} a ${offset + width} mm.`, ...plan.totals.map((t) => `${t.bars} barra(s) de 6 m de ${t.profileName}: ${t.meters} m, ${t.kg} kg, sobra ${t.wastePct} %.`), ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"),
        { item, issues, bars: plan.totals },
      );
    },
  );

  server.registerTool(
    "world_place_appliance",
    {
      title: "Colocar electrodoméstico",
      description: "Coloca un electrodoméstico como volumen de referencia contra un muro: fridge (nevera 700x1750x700), range (estufa de piso 600x900x600), washer (lavadora 600x850x600), dishwasher (lavavajillas 600x850x600), oven (horno 600x600x550), microwave (microondas 500x300x400), dryer (secadora 600x850x600). Pasa width, height y depth con las medidas del modelo real si el usuario las tiene. No entra al despiece ni al precio. Devuelve los avisos: conexiones que le faltan a menos de un metro (toma, agua, desagüe, gas) y poco espacio al frente para abrirlo.",
      inputSchema: {
        roomId: z.string(), wall,
        offset: z.number().int().min(0).describe("mm desde el extremo izquierdo del muro, mirándolo desde dentro"),
        type: z.enum(["fridge", "range", "washer", "dishwasher", "oven", "microwave", "dryer"]),
        width: z.number().int().min(200).max(2000).optional(), height: z.number().int().min(200).max(2400).optional(), depth: z.number().int().min(200).max(1200).optional(),
        elevation: z.number().int().min(0).default(0).describe("mm sobre el piso; por ejemplo 800 para un horno de torre"),
        gap: z.number().int().min(0).default(0).describe("Separación del muro en mm"),
        name: z.string().optional().describe("Por ejemplo la marca y el modelo"),
      },
    },
    async ({ roomId, wall: w, offset, type, width, height, depth, elevation, gap, name }) => {
      const world = store.load();
      const spec = APPLIANCES[type];
      const item = placeCabinet(world, { roomId, wall: w, offset, elevation, gap, name, params: { width: width ?? spec.width, height: height ?? spec.height, depth: depth ?? spec.depth }, appliance: { type } });
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.itemId === item.id);
      return text([`${item.name} (id: ${item.id}) de ${item.params.width} x ${item.params.height} x ${item.params.depth} mm en el ${WALL_NAMES[item.wall]}, de ${offset} a ${offset + item.params.width} mm. Necesita ${spec.clearance} mm libres al frente${spec.needs.length ? ` y cerca: ${spec.needs.join(", ")}` : ""}.`, ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"), { item, issues });
    },
  );

  server.registerTool(
    "world_remove_item",
    { title: "Quitar mueble", description: "Quita un mueble del mundo por su id.", inputSchema: { itemId: z.string() } },
    async ({ itemId }) => {
      const world = store.load();
      if (!removeItem(world, itemId)) throw new Error(`No existe el mueble "${itemId}".`);
      store.save(world);
      return text(`Mueble ${itemId} quitado.`);
    },
  );

  server.registerTool(
    "world_update_item",
    {
      title: "Modificar mueble",
      description: "Cambia medidas, posición o partes de un mueble ya colocado. Solo envía los campos que cambian. Si el resultado no cabe, no cambia nada y explica por qué.",
      inputSchema: {
        itemId: z.string(),
        name: z.string().optional(),
        wall: wall.optional(),
        offset: z.number().int().min(0).optional(),
        elevation: z.number().int().min(0).optional(),
        gap: z.number().int().min(0).optional().describe("Separación del muro en mm; 0 lo pega al muro"),
        rotate: z.number().int().min(1).max(3).optional().describe("Cuartos de vuelta a la derecha, sin moverlo de sitio (conserva el centro). Se aplica antes que los demás cambios"),
        width: z.number().int().min(100).max(3000).optional(),
        height: z.number().int().min(100).max(3000).optional(),
        depth: z.number().int().min(100).max(1000).optional(),
        shelves: z.number().int().min(0).max(20).optional(),
        doors: z.number().int().min(0).max(8).optional(),
        dividers: z.number().int().min(0).max(8).optional(),
        drawers: z.number().int().min(0).max(10).optional(),
        drawerHeight: z.number().int().min(100).max(400).optional(),
        hangingBar: z.boolean().optional(),
        plinthHeight: z.number().int().min(0).max(200).optional(),
        joinery: z.enum(["confirmat", "minifix", "dowel", "pocket-screw"]).optional(),
      },
    },
    async ({ itemId, name, wall: w, offset, elevation, gap, rotate, ...params }) => {
      const world = store.load();
      const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined));
      const topBefore = world.items.find((i) => i.id === itemId)?.params.countertop;
      if (rotate) rotateItem(world, itemId, rotate);
      const item = updateItem(world, itemId, { ...(name !== undefined ? { name } : {}), ...(w ? { wall: w } : {}), ...(offset !== undefined ? { offset } : {}), ...(elevation !== undefined ? { elevation } : {}), ...(gap !== undefined ? { gap } : {}), params: clean });
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.itemId === item.id);
      return text([`${item.name}: ${item.params.width} x ${item.params.height} x ${item.params.depth} mm, ${item.gap ? `a ${item.gap} mm del` : "en el"} ${WALL_NAMES[item.wall]}, de ${item.offset} a ${item.offset + item.params.width}.${droppedCutoutsNote(topBefore, item.params.countertop)}`, ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"), { item, issues });
    },
  );

  server.registerTool(
    "world_command",
    {
      title: "Orden en lenguaje natural sobre una selección",
      description: 'Aplica una orden corta en español sobre lo seleccionado, igual que la barra de comandos del visor: "pon una puerta de 80 x 205 a 2 m de la izquierda" (muro), "ensancha 10 cm" (mueble), "muévela 20 cm a la derecha" (abertura), "cocina de 2,8 x 2,4 m" (sin selección). Para la selección envía roomId + wall, o itemId, o roomId + openingId, o solo roomId, o nada.',
      inputSchema: { text: z.string(), roomId: z.string().optional(), wall: wall.optional(), itemId: z.string().optional(), openingId: z.string().optional(), blockId: z.string().optional().describe("Con roomId: una columna o esquina cerrada de esa habitación"), pointId: z.string().optional().describe("Con roomId: una toma, un interruptor o una luz de esa habitación") },
    },
    async ({ text: order, roomId, wall: w, itemId, openingId, blockId, pointId }) => {
      const selection: Selection = itemId ? { kind: "item", itemId } : roomId && pointId ? { kind: "point", roomId, pointId } : roomId && blockId ? { kind: "block", roomId, blockId } : roomId && openingId ? { kind: "opening", roomId, openingId } : roomId && w ? { kind: "wall", roomId, wall: w } : roomId ? { kind: "room", roomId } : { kind: "world" };
      const world = store.load();
      const result = runCommand(world, selection, order);
      if (result.ok) store.save(world);
      return { ...text(result.message, { ...result }), isError: !result.ok };
    },
  );

  server.registerTool(
    "world_plan",
    {
      title: "Plano 2D de la casa",
      description: "Devuelve el plano de la casa visto desde arriba, en texto: cada habitación con sus medidas por dentro, m² libres (sin columnas ni esquinas cerradas), perímetro, cuántas puertas, ventanas y pasos tiene y con qué habitación comparte cada muro. Con svg: true también entrega el plano dibujado en SVG (muros con su grosor, puertas con su barrido, ventanas, muebles, puntos, cotas en mm y escala), listo para guardar o imprimir. Úsala para entender cómo es el lugar antes de proponer cambios de muros.",
      inputSchema: {
        svg: z.boolean().default(false).describe("true: incluye el SVG del plano"),
        items: z.boolean().default(true).describe("Con svg: dibujar los muebles"),
      },
    },
    async ({ svg, items }) => {
      const world = store.load();
      const summary = describePlan(world);
      if (!svg) return text(summary);
      const drawing = planSvg(world, { items });
      return { content: [{ type: "text" as const, text: summary }, { type: "text" as const, text: drawing }], structuredContent: { svg: drawing } };
    },
  );

  server.registerTool(
    "world_move_wall",
    {
      title: "Correr un muro",
      description: "Corre la cara interior de un muro: delta en mm, positivo hacia afuera (agranda la habitación) y negativo hacia adentro (la achica). Nada de la casa se mueve, salvo lo que va en ese muro (sus puertas y ventanas, sus tomas y los muebles pegados a él). Si el muro es compartido, la habitación vecina se achica o se agranda lo mismo. Si algo deja de caber o choca, no cambia nada y explica hasta dónde sí se puede. Pregunta al usuario antes de correr muros: cambia la casa.",
      inputSchema: {
        roomId: z.string(),
        wall,
        delta: z.number().int().min(-30000).max(30000).describe("mm; positivo hacia afuera, negativo hacia adentro"),
      },
    },
    async ({ roomId, wall: w, delta }) => {
      const world = store.load();
      const move = moveWall(world, roomId, w, delta);
      store.save(world);
      return text(describeWallMove(move), { room: move.room, ...(move.neighbor ? { neighbor: move.neighbor.room } : {}) });
    },
  );

  server.registerTool(
    "world_set_site",
    {
      title: "Lugar y orientación de la casa",
      description: "Fija dónde está la casa (una ciudad conocida, o latitud y longitud) y hacia dónde mira de verdad el muro norte del modelo. Hace falta para el estudio de sol. north son grados desde el norte en sentido horario: 0 = el muro norte mira al norte, 90 = mira al este. Pregunta al usuario la orientación; no la supongas.",
      inputSchema: {
        place: z.string().optional().describe("Ciudad: Bogotá, Medellín, Cali, Barranquilla, Cartagena, Bucaramanga, Pereira, Ciudad de México, Lima, Quito, Madrid..."),
        latitude: z.number().min(-66).max(66).optional(),
        longitude: z.number().min(-180).max(180).optional(),
        utcOffset: z.number().min(-12).max(14).optional().describe("Horas respecto a UTC de la hora local"),
        north: z.number().min(0).max(360).optional().describe("Hacia dónde mira el muro norte del modelo, en grados"),
      },
    },
    async (input) => {
      const world = store.load();
      const site = setSite(world, input);
      store.save(world);
      return text(`Lugar: ${site.place ?? "coordenadas"} (latitud ${site.latitude}, longitud ${site.longitude}, UTC${site.utcOffset >= 0 ? "+" : ""}${site.utcOffset}). El muro norte del modelo mira al ${compassName(site.north)} (${site.north}°).`, { site });
    },
  );

  server.registerTool(
    "world_sun",
    {
      title: "Estudio de sol",
      description: "Por cada ventana, cuántas horas de sol directo recibe en una fecha, de qué hora a qué hora, hasta dónde entra y sobre qué muebles cae. Sin fecha, da los dos solsticios y un equinoccio. Con time (HH:MM, hora local) dice además dónde está el sol en ese momento. No cuenta edificios vecinos, árboles, aleros ni cortinas. Requiere world_set_site.",
      inputSchema: { roomId: z.string().optional(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("AAAA-MM-DD"), time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().describe("Hora local, HH:MM en 24 horas") },
    },
    async ({ roomId, date, time }) => {
      const world = store.load();
      if (!world.site) throw new Error("Falta el lugar de la casa. Usa world_set_site con la ciudad y la orientación.");
      const year = new Date().getFullYear();
      const days = date ? [{ label: date, date }] : REFERENCE_DAYS(year);
      const lines = days.flatMap((d) => sunSummary(world, d.date, roomId));
      if (time) {
        const [h, m] = time.split(":").map(Number);
        const pos = sunPosition(world.site, days[0].date, h * 60 + m);
        lines.push(pos.altitude > 0 ? `A las ${time} del ${days[0].date} el sol está a ${pos.altitude}° de altura y viene del ${compassName(pos.azimuth)} (${pos.azimuth}°).` : `A las ${time} del ${days[0].date} es de noche.`);
      }
      return text(lines.join("\n"), { site: world.site, days: days.map((d) => ({ date: d.date, windows: sunReport(world, d.date, roomId) })) });
    },
  );

  server.registerTool(
    "world_add_point",
    {
      title: "Agregar punto eléctrico",
      description: "Agrega una toma, un interruptor o un punto de datos en un muro, o una luz en el techo. Sin altura usa la habitual: tomas y datos a 300 mm, interruptores a 1100 mm, tomas sobre mesón a 1100 mm (pásala en height). En cocina, baño, lavadero y exteriores las tomas salen con protección GFCI. No deja poner puntos dentro de puertas o ventanas ni en muro tapado por una columna. Son alturas de práctica común, no una revisión de norma: la instalación la valida un electricista. Para mover o quitar: world_command con roomId y pointId.",
      inputSchema: {
        roomId: z.string(),
        kind: z.enum(["outlet", "switch", "data", "light", "water", "drain", "gas"]).describe("outlet = toma; switch = interruptor; data = red o TV; light = luz de techo; water = punto de agua (550 mm); drain = desagüe (500 mm); gas = punto de gas (700 mm)"),
        name: z.string().optional(),
        wall: wall.optional().describe("Para toma, interruptor y datos"),
        offset: z.number().int().min(0).optional().describe("mm desde el extremo izquierdo del muro, mirándolo desde dentro"),
        height: z.number().int().min(100).optional().describe("mm sobre el piso terminado"),
        x: z.number().int().min(0).optional().describe("Solo luz: mm desde el muro oeste"),
        z: z.number().int().min(0).optional().describe("Solo luz: mm desde el muro norte"),
        gfci: z.boolean().optional().describe("Toma con protección de falla a tierra"),
      },
    },
    async ({ roomId, ...input }) => {
      const world = store.load();
      const point = addPoint(world, roomId, input);
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.roomId === roomId && /point|drill/.test(i.code));
      return text([`${point.name} (id: ${point.id}) ${point.kind === "light" ? `en el techo, a ${point.x} mm del muro oeste y ${point.z} del norte` : `en el ${WALL_NAMES[point.wall!]}, a ${point.offset} mm de la izquierda y ${point.height} mm del piso${point.gfci ? ", con protección GFCI" : ""}`}.`, ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"), { point, issues });
    },
  );

  server.registerTool(
    "world_kitchen",
    {
      title: "Cocina por módulos: en línea o en L, y con isla",
      description: "Propone, y con apply coloca, una cocina sobre un muro: bajos de 90 x 60 con un mesón corrido, y altos de 70 x 35 a 1,5 m. Centra el módulo del lavaplatos sobre su desagüe y el de la estufa sobre su punto de gas (ponlos antes con world_add_fixture), pone la cajonera junto a la estufa, respeta ventanas y deja libre para la campana. Sin apply solo devuelve la propuesta, para mostrársela al usuario antes de colocar nada. Es un punto de partida: cada módulo se ajusta después con world_update_item o world_command. Con appliances reserva sitio y coloca como volúmenes de referencia: fridge en una punta, dishwasher junto al lavaplatos bajo el mesón (si al otro lado no cabe un mueble de 300 porque ahí termina la fila, lleva en la punta un costado de remate: un tablero de 18 mm, role \"panel\", que la cierra y sostiene el mesón), oven en un mueble junto a la estufa y range (estufa de piso) sobre el punto de gas. Sin punto de gas en la fila, oven va igual en su mueble, a 300 mm o más del lavaplatos y de la nevera, sin nada del cuarto a menos de 800 mm de su puerta y, si hay otro sitio, no delante de un punto de agua; ese mueble es la zona de cocción: la estufa eléctrica o de inducción va encima, sin alto ni toma de mesón sobre él. Con tower: true en el oven, el horno va en una torre de 600 de ancho junto a la nevera nueva (sin ella, en la punta más lejana del lavaplatos), con tres cajas apiladas (role \"tower\": abajo de 0 a 720, en medio de 720 a 1380 con el horno a 738, y arriba hasta la tapa de los altos si la cocina los lleva), sin mesón ni alto encima; si no cabe en ninguna punta no se coloca, y el motivo lo dice. Con una estufa de piso pedida el horno sobra, aunque ella ya estuviera en el muro. Respeta y no repite los aparatos que ya estén en ese muro. Lo que no cabe vuelve en plan.skipped con su motivo. Si la cocina lleva altos, sobre cada nevera de la fila pone además un mueble puente (\"Puente nevera\", entre los altos de plan.modules), con 50 mm de aire sobre ella y hasta la tapa de los altos: pasa en height de la nevera su alto real si el usuario lo sabe, o bridge: false si no lo quiere; si no caben 300 mm o estorba algo, no se pone y una nota dice por qué. Con outlets: true la cocina propone también sus tomas, todas con protección GFCI, en plan.points: una detrás de cada aparato nuevo que la pide y no tiene una a un metro (nevera a 1200 mm del piso, lavavajillas y horno a 300, horno de torre a 1000), y sobre el mesón a 1100 mm, una cada 1,2 m, fuera del lavaplatos y de la estufa, a 50 cm o más de un punto de gas, sin repetir las que ya estén, sin caer encima de otro punto del muro ni detrás de un mueble colgado. No mueven ningún mueble, y la que no se puede poner se omite y una nota dice por qué. Con apply las coloca junto con la cocina y devuelve sus ids en pointIds. Sin outlets la cocina sale sin tomas nuevas: los avisos y la nota \"Falta por conectar\" dicen cuáles faltan (esa nota le dice al usuario que deshaga y pida la cocina otra vez con \"y tomas\": aquí es repetir la llamada con outlets: true). No crea interruptores, luces ni la toma de la campana, y no agrega tomas a una cocina ya armada. Son alturas de práctica común: la instalación la valida un electricista. Con corner arma una cocina en L: en este muro llega hasta la esquina (corner.side, mirando el muro desde dentro; sin él, la del muro vecino con más tramo libre desde ella, y en empate la derecha) con un \"Bajo esquinero\" ciego de 1000 y un \"Alto esquinero\" de 700, sigue por el muro vecino desde 650 mm de la esquina (los altos desde 400) con su mesón unido a tope, toma length y corner.length como el largo de cada brazo contando la esquina, pone cada aparato en el primer brazo donde cabe (el horno sin torre y la estufa de piso en el del punto de gas; nevera y torre en una punta libre), devuelve el otro brazo en plan.turn, y si algo estorba en la esquina (también un punto de gas a cualquier altura), si la esquina le quita el sitio al módulo del lavaplatos o de la estufa de un punto, o si el muro vecino no da para un módulo de 300 después de los 650, falla con un error que lo dice. Con island pone además una isla de guardado frente a la fila (en la L, frente al brazo de este muro), paralela a ella y mirándola: bajos de cocina en fila (role \"island\", \"Isla 1\", \"Isla 2\"… y una \"Isla · cajonera\", frente a la estufa si la hay), sueltos en el cuarto, apoyados de espaldas en el muro de enfrente con gap, con un mesón propio de punta a punta que vuela 20 mm. Su ancho, island.width, va de 900 a 3000; por defecto el de la fila de bajos sin nevera ni torre, hasta 2400, en módulos iguales. Va centrada frente a esos bajos y se corre lo justo para caber sin salirse del frente de la fila. Deja un pasillo de 1000 entre los frentes de los dos mesones (island.aisle, de 900 a 1500; si no cabe, baja hasta 900), y 900 o más de paso detrás y en cada punta, hasta muros, muebles, columnas y el frente del brazo de giro; no se pone frente a una puerta (900 libres, o el ancho de la hoja). Si no cabe, la cocina se arma igual sin ella y plan.skipped trae { type: \"island\", reason } con sus números. La propuesta la devuelve en plan.island (wall, gap, from, width, aisle, passage, modules, notes; el offset de sus módulos se mide en el muro de enfrente) y con apply sus ids van aparte en islandIds. El mesón lleva dibujados sus calados: el del lavaplatos sobre su módulo y el de la estufa de empotrar sobre el suyo (o sobre el mueble del horno cuando es la zona de cocción; con estufa de piso no hay), centrados, a 50 mm del frente, a 50 o más del fondo, de las puntas y de una unión, y entre los costados del módulo; van en countertop.cutouts del que lleva el mesón (x desde su costado izquierdo) y una nota dice la medida y el sitio de cada uno. De costumbre 760 x 440 y 560 x 490; junto a una punta se angostan y la nota lo dice. Con cutouts pides otras medidas (lavaplatos 300 a 1000 x 300 a 550, estufa 400 a 900 x 400 a 550): si no caben, error con los números y no se coloca nada. Con countertop.material \"postformado\" (28 mm), \"granito\" o \"cuarzo\" (20 mm) el mesón, el de la isla y el de la L, no sale del tablero: se cotiza por metro lineal (cada tramo redondeado a 10 cm), el cuerpo de los bajos baja lo que mide para que el alto siga en 900, y si un tramo pasa de la pieza más larga (3050 en postformado, 3000 en piedra) va en piezas unidas sobre el costado de un mueble y nunca sobre un calado (countertop.joints). La propuesta lo dice en una frase. Sin countertop, o con \"melamine\", el mesón de siempre.",
      inputSchema: {
        roomId: z.string(), wall,
        from: z.number().int().min(0).optional().describe("Dónde arranca, en mm desde la izquierda del muro. Por defecto, el tramo libre más largo"),
        length: z.number().int().min(300).optional().describe("Largo en mm. Por defecto todo el tramo libre, hasta 4000"),
        uppers: z.boolean().default(true).describe("Con muebles altos"),
        appliances: z.array(z.object({
          type: z.enum(["fridge", "dishwasher", "oven", "range"]),
          width: z.number().int().min(450).max(1000).optional().describe("Ancho real en mm, si el usuario lo sabe: nevera 500 a 1000, lavavajillas 450 a 600, estufa de piso 500 a 900"),
          side: z.enum(["left", "right"]).optional().describe("Solo fridge: punta de la cocina. Por defecto la escoge Handy"),
          height: z.number().int().optional().describe("Solo fridge: alto real en mm, de 1400 a 2100. Por defecto 1750. De él sale la altura del mueble puente"),
          tower: z.boolean().optional().describe("Solo oven: true = horno de torre, a la altura de la vista, junto a la nevera; sin él, el horno va bajo el mesón"),
        })).max(4).default([]).describe("Electrodomésticos a los que la cocina les reserva sitio"),
        outlets: z.boolean().default(false).describe("true = la cocina pone también sus tomas, con protección GFCI: las de los aparatos nuevos y las del mesón. false = sin tomas"),
        bridge: z.boolean().default(true).describe("true = con mueble puente sobre cada nevera de la fila, si la cocina lleva altos. false = sin él"),
        corner: z.object({
          side: z.enum(["left", "right"]).optional().describe("La esquina, mirando el muro desde dentro. Por defecto, la del muro vecino con más tramo libre desde ella"),
          length: z.number().int().min(950).optional().describe("Largo del brazo del muro vecino en mm, contando la esquina. Por defecto su tramo libre desde ella, hasta 4000"),
        }).optional().describe("Cocina en L: sigue por el muro vecino de una esquina. Sin esto, la cocina va en línea"),
        island: z.union([z.boolean(), z.object({
          width: z.number().int().optional().describe("Ancho de la isla en mm, de 900 a 3000. Por defecto el de la fila de bajos sin nevera ni torre, hasta 2400"),
          aisle: z.number().int().optional().describe("Pasillo en mm entre el frente del mesón de la fila y el de la isla, de 900 a 1500. Por defecto 1000"),
        })]).optional().describe("Isla de guardado frente a la fila, mirándola: true con lo de costumbre, o su ancho y su pasillo. Sin esto, sin isla"),
        countertop: z.object({ material: z.enum(["melamine", "postformado", "granito", "cuarzo"]).describe("melamine: del mismo tablero, como siempre. postformado (28 mm), granito o cuarzo (20 mm): por metro, lo corta la tienda") }).optional().describe("De qué es el mesón. Por defecto, del mismo tablero"),
        cutouts: z.object({
          sink: z.object({ width: z.number().int(), depth: z.number().int() }).optional().describe("Calado del lavaplatos en mm: ancho de 300 a 1000 y fondo de 300 a 550. Por defecto 760 x 440"),
          cooktop: z.object({ width: z.number().int(), depth: z.number().int() }).optional().describe("Calado de la estufa de empotrar en mm: ancho de 400 a 900 y fondo de 400 a 550. Por defecto 560 x 490"),
        }).optional().describe("Medidas de los calados, si el usuario las sabe (las da la plantilla del fabricante)"),
        apply: z.boolean().default(false).describe("true = colocar los módulos, los aparatos y las tomas en el mundo; false = solo proponer"),
      },
    },
    async ({ roomId, wall: w, from, length, uppers, appliances, outlets, bridge, corner, island, countertop, cutouts, apply }) => {
      const world = store.load();
      const opts = { roomId, wall: w, from, length, uppers, appliances, outlets, bridge, ...(corner ? { corner } : {}), ...(island ? { island } : {}), ...(countertop ? { countertop } : {}), ...(cutouts ? { cutouts } : {}) };
      if (!apply) {
        const plan = planKitchen(world, opts);
        return text([...describeKitchen(plan), "Propuesta sin colocar. Para colocarla, repite con apply: true."].join("\n"), { plan, applied: false });
      }
      const { plan, items, points } = buildKitchen(world, opts);
      store.save(world);
      const issues = checkWorld(world).filter((i) => items.some((it) => it.id === i.itemId));
      // La isla va al final de lo colocado: sus ids aparte. En la L, los ids de cada brazo por separado: primero el de este muro.
      const islandIds = plan.island ? items.slice(-plan.island.modules.length).map((i) => i.id) : [];
      const kitchen = items.slice(0, items.length - islandIds.length);
      const arms = plan.turn ? [plan.wall, plan.turn.wall].map((wall) => ({ wall, itemIds: kitchen.filter((i) => i.wall === wall).map((i) => i.id), pointIds: points.filter((p) => p.wall === wall).map((p) => p.id) })) : undefined;
      const placed = [...(arms ? arms.map((a) => `Colocados en el ${WALL_NAMES[a.wall]}: ${a.itemIds.join(", ")}.`) : [`Colocados: ${kitchen.map((i) => i.id).join(", ")}.`]), ...(islandIds.length ? [`Isla: ${islandIds.join(", ")}.`] : [])];
      return text([...describeKitchen(plan), ...placed, ...(points.length ? [`Tomas: ${points.map((p) => p.id).join(", ")}.`] : []), ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"), { plan, applied: true, itemIds: items.map((i) => i.id), pointIds: points.map((p) => p.id), ...(arms ? { arms } : {}), ...(plan.island ? { islandIds } : {}), issues });
    },
  );

  server.registerTool(
    "world_add_fixture",
    {
      title: "Puntos de un aparato: agua, desagüe y gas",
      description: "Agrega de una vez los puntos de servicio de un aparato, a sus alturas habituales y centrados en un eje del muro: lavaplatos y lavamanos (agua a 550, desagüe a 500), lavadero, lavadora (agua a 1100, desagüe a 900), sanitario (agua a 200; su desagüe va en el piso), ducha (mezclador a 1100, salida a 2000), calentador (agua y gas a 1300) y estufa (gas a 700). Después, world_check avisa si un mueble con cajones o repisas choca con el sifón, si un punto de gas queda dentro de un mueble cerrado, o si hay una toma sin protección junto al agua. Son alturas de práctica común; las confirma quien instala.",
      inputSchema: { roomId: z.string(), fixture: z.enum(["lavaplatos", "lavamanos", "lavadero", "lavadora", "sanitario", "ducha", "calentador", "estufa"]), wall, offset: z.number().int().min(0).describe("Eje del aparato, en mm desde el extremo izquierdo del muro"), hot: z.boolean().default(false).describe("Agregar punto de agua caliente") },
    },
    async ({ roomId, fixture, wall: w, offset, hot }) => {
      const world = store.load();
      const made = addFixture(world, roomId, fixture, w, offset, { hot });
      store.save(world);
      const issues = checkWorld(world).filter((i) => i.roomId === roomId && /point|drill|service|gas|outlet-near/.test(i.code));
      return text([`${FIXTURES[fixture].label} en el ${WALL_NAMES[w]}: ${made.map((m) => `${m.name} (id: ${m.id}) a ${m.offset} de la izquierda y ${m.height} del piso`).join("; ")}.`, ...(FIXTURES[fixture].note ? [FIXTURES[fixture].note!] : []), ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"), { points: made, issues });
    },
  );

  server.registerTool(
    "world_electrical",
    {
      title: "Resumen eléctrico de una habitación",
      description: "Puntos eléctricos de una habitación, las franjas donde no conviene perforar (la vertical de cada toma e interruptor, por donde suele ir la tubería), el estimado de cajas, tubería y cable, y los avisos: puntos tapados por muebles y muebles que se fijan sobre una franja. Con spread: true reparte tomas generales por los tramos libres para que ningún punto del muro quede a más de 1,8 m de una.",
      inputSchema: { roomId: z.string(), spread: z.boolean().default(false).describe("Repartir tomas automáticamente antes de resumir") },
    },
    async ({ roomId, spread }) => {
      const world = store.load();
      const made = spread ? spreadOutlets(world, roomId) : [];
      if (made.length) store.save(world);
      const room = getRoom(world, roomId);
      const t = electricalTakeoff(room);
      const bands = drillBands(room);
      const issues = checkWorld(world).filter((i) => i.roomId === roomId && /point|drill/.test(i.code));
      return text([
        ...(made.length ? [`Repartí ${made.length} toma(s): ${made.map((m) => `${WALL_NAMES[m.wall!]} a ${m.offset}`).join("; ")}.`] : []),
        `${room.name}: ${t.outlets} toma(s) (${t.gfci} con GFCI), ${t.switches} interruptor(es), ${t.data} de datos, ${t.lights} luz(ces). Estimado: ${t.boxes} cajas, ${t.conduitM} m de tubería, ${t.wireM} m de cable.`,
        ...describeElectrical(room).slice(1),
        ...(bands.length ? [`No perforar sin comprobar, de piso a techo: ${bands.map((b) => `${WALL_NAMES[b.wall]} de ${b.from} a ${b.to} (${b.name})`).join("; ")}.`] : []),
        ...issues.map((i) => `[${i.level}] ${i.message}`),
      ].join("\n"), { takeoff: t, points: room.points ?? [], bands, issues, made });
    },
  );

  server.registerTool(
    "world_add_block",
    {
      title: "Agregar columna, buitrón o esquina cerrada",
      description: "Agrega un macizo dentro de una habitación: una columna, un buitrón, una chimenea, un muro bajo, o una esquina cerrada que convierte el rectángulo en una L. Descuenta piso, bloquea tramos de muro y estorba a los muebles. Para una L, pon el macizo en la esquina (por ejemplo x = ancho de la habitación menos su ancho, z = 0 para la esquina noreste). Para moverlo o cambiarlo usa world_command con roomId y blockId.",
      inputSchema: {
        roomId: z.string(),
        name: z.string().optional().describe("Columna, Buitrón, Esquina cerrada, Muro bajo..."),
        x: z.number().int().min(0).describe("Distancia en mm desde el muro oeste hasta el macizo"),
        z: z.number().int().min(0).describe("Distancia en mm desde el muro norte hasta el macizo"),
        width: z.number().int().min(50).describe("De oeste a este, en mm"),
        depth: z.number().int().min(50).describe("De norte a sur, en mm"),
        height: z.number().int().min(50).optional().describe("Alto en mm; sin él llega al techo"),
      },
    },
    async ({ roomId, ...input }) => {
      const world = store.load();
      const block = addBlock(world, roomId, input);
      store.save(world);
      const room = getRoom(world, roomId);
      const issues = checkWorld(world).filter((i) => i.roomId === roomId && i.code === "hits-block");
      return text([`${block.name} (id: ${block.id}) de ${block.width} x ${block.depth} mm en ${room.name}, a ${block.x} mm del muro oeste y ${block.z} mm del muro norte${block.height ? `, alto ${block.height}` : ", hasta el techo"}. Piso libre: ${(roomArea(room) / 1e6).toFixed(2)} m².`, ...issues.map((i) => `[${i.level}] ${i.message}`)].join("\n"), { block, freeAreaM2: roomArea(room) / 1e6, issues });
    },
  );

  server.registerTool(
    "world_add_cutout",
    {
      title: "Recortar una habitación (L, T, U)",
      description: "Agrega un recorte: un macizo a toda altura pegado al menos a un muro, que cambia la forma del recinto. Uno en una esquina la deja en L; uno en un solo muro, sin tocar esquinas, en U; dos en las dos esquinas de un mismo muro, en T. Medidas en mm desde la esquina interior noroeste de la habitación: x desde el muro oeste, z desde el muro norte, width de oeste a este, depth de norte a sur. Rechaza si no toca ningún muro (para una columna suelta usa world_add_block), si se sale, ocupa más del 60 %, se cruza con otro macizo, tapa una puerta o ventana (también la de la vecina) o deja la habitación en dos pedazos. Con check: true solo dice si cabe.",
      inputSchema: {
        roomId: z.string(),
        x: z.number().int().min(0), z: z.number().int().min(0),
        width: z.number().int().min(50), depth: z.number().int().min(50),
        check: z.boolean().default(false),
      },
    },
    async ({ roomId, check, ...rect }) => {
      const world = store.load();
      if (check) { const found = cutoutProblem(world, roomId, rect), problem = found && forAi(found); return text(problem ? `No se puede: ${problem}` : "Se puede.", { problem: problem ?? null }); }
      let block;
      try { block = addCutout(world, roomId, rect); } catch (e) { throw new Error(forAi((e as Error).message)); }
      store.save(world);
      const room = getRoom(world, roomId), shape = roomShape(room), outline = roomOutline(room);
      return text(`${block.name} (id: ${block.id}) de ${block.width} x ${block.depth} mm en ${room.name}, a ${block.x} mm del muro oeste y ${block.z} mm del muro norte. ${room.name} queda ${shape === "rectangular" ? "rectangular" : SHAPE_WORDS[shape]}, con ${(roomArea(room) / 1e6).toFixed(2)} m² libres y un contorno de ${outline.points.length} vértices.`, { block, shape, outline });
    },
  );

  server.registerTool(
    "world_add_inner_wall",
    {
      title: "Muro interior suelto",
      description: "Agrega un muro interior (un tabique) dentro de una habitación: un macizo delgado a toda altura que se dibuja como muro, estorba a los muebles y descuenta piso, sin cambiar la forma del recinto. x y z son su esquina noroeste en mm desde los muros oeste y norte; along dice hacia dónde va: \"z\" de norte a sur, \"x\" de oeste a este. Por ejemplo, uno de 2 m que sale del muro norte a 1,5 m del muro oeste: x 1500, z 0, length 2000, along z. Rechaza si mide menos de 300 de largo, se sale, se monta sobre otro macizo o tapa una puerta o ventana. Si parte la habitación en dos lo crea igual y lo avisa. Para cambiarlo usa world_command con roomId y blockId (\"largo 2,5 m\", \"grosor 15 cm\", \"muévelo 20 cm al este\").",
      inputSchema: {
        roomId: z.string(),
        x: z.number().int().min(0), z: z.number().int().min(0),
        length: z.number().int().min(1),
        along: z.enum(["x", "z"]).describe("x: de oeste a este; z: de norte a sur"),
        thickness: z.number().int().min(50).max(600).default(100),
        check: z.boolean().default(false),
      },
    },
    async ({ roomId, check, ...input }) => {
      const world = store.load();
      if (check) { const problem = innerWallProblem(world, roomId, input); return text(problem ? `No se puede: ${problem}` : "Se puede.", { problem: problem ?? null }); }
      const { block, splits } = addInnerWall(world, roomId, input);
      store.save(world);
      const room = getRoom(world, roomId);
      return text(`${block.name} (id: ${block.id}) de ${input.length} mm de largo y ${input.thickness} de grosor en ${room.name}, x ${block.x}–${block.x + block.width}, z ${block.z}–${block.z + block.depth}. Piso libre: ${(roomArea(room) / 1e6).toFixed(2)} m².${splits ? ` ${splitWallNote(room)}` : ""}`, { block, splits });
    },
  );

  server.registerTool(
    "world_move_room",
    {
      title: "Trasladar una habitación",
      description: "Traslada una habitación entera dx mm al este y dz mm al sur (negativos: al oeste y al norte), con todo lo que tiene dentro: muebles, puertas, ventanas, macizos, puntos y piso. Con withNeighbors mueve también las habitaciones unidas a ella por muros compartidos. Rechaza sin cambiar nada, y dice hasta dónde sí se puede, si se monta sobre otra habitación, si deja de apoyarse en la vecina por un muro compartido (a lo largo de ese muro sí se corre) o si una puerta compartida deja de dar a la otra. Pregunta al usuario antes de mover habitaciones: cambia la casa.",
      inputSchema: {
        roomId: z.string(),
        dx: z.number().int().min(-100000).max(100000).default(0).describe("mm hacia el este; negativo hacia el oeste"),
        dz: z.number().int().min(-100000).max(100000).default(0).describe("mm hacia el sur; negativo hacia el norte"),
        withNeighbors: z.boolean().default(false),
      },
    },
    async ({ roomId, dx, dz, withNeighbors }) => {
      const world = store.load();
      if (!dx && !dz) { const room = getRoom(world, roomId); return text(`${room.name} no se movió: dx y dz son 0.`, { rooms: [{ id: room.id, origin: room.origin }] }); }
      let move;
      try { move = moveRoom(world, roomId, dx, dz, { withNeighbors }); } catch (e) { throw new Error(forAi((e as Error).message)); }
      store.save(world);
      return text(describeRoomMove(move), { rooms: move.rooms.map((r) => ({ id: r.id, origin: r.origin })) });
    },
  );

  server.registerTool(
    "world_remove_block",
    { title: "Quitar columna o esquina cerrada", description: "Quita un macizo de una habitación por su id (ver world_describe).", inputSchema: { roomId: z.string(), blockId: z.string() } },
    async ({ roomId, blockId }) => {
      const world = store.load();
      if (!removeBlock(world, roomId, blockId)) throw new Error(`No existe "${blockId}" en esa habitación.`);
      store.save(world);
      return text(`${blockId} quitado. Piso libre: ${(roomArea(getRoom(world, roomId)) / 1e6).toFixed(2)} m².`);
    },
  );

  server.registerTool(
    "world_check",
    {
      title: "Revisar el mundo",
      description: "Revisa todo: solapes entre muebles, puertas y ventanas tapadas, colisiones al abrir puertas contra muros y otros muebles, lo que queda donde abre la hoja de una puerta de la casa (door-swing) y reglas constructivas de cada mueble.",
      inputSchema: {},
    },
    async () => {
      const issues = checkWorld(store.load());
      return text(issues.map((i) => `[${i.level}] ${i.message}`).join("\n") || "Sin avisos: todo cabe y abre sin chocar.", { issues });
    },
  );

  server.registerTool(
    "world_quote",
    {
      title: "Cotizar el mundo",
      description: "Cotiza todo el mundo: muebles (tableros según plano de corte, tapacanto, herrajes, perfiles) y pisos (cajas, pega, boquilla), o solo los muebles indicados. Usa los precios propios del usuario si existen (prices_needed, price_set); si no, un catálogo de ejemplo con precios ficticios. Nunca inventes ni ajustes precios: lo que falte, búscalo y anótalo.",
      inputSchema: { itemIds: z.array(z.string()).optional() },
    },
    async ({ itemIds }) => {
      const world = store.load();
      const book = prices.load();
      const quote = await quoteWorld(world, activeProviders(book, providers), itemIds, { today: today() });
      // El mesón por metro se dice en metros: "Mesón de granito 20 mm: 4 m x 120".
      const lines = quote.lines.map((l) => `${l.description}: ${l.qty} ${l.category === "countertop" ? "m" : l.unit} x ${l.unitPrice} = ${Number(l.total.toFixed(2))}${l.missing ? " (SIN PRECIO)" : ""}${l.offer ? ` · ${l.offer.store} · ${l.offer.fetchedAt}` : ""}`);
      const source = book.entries.length ? "precios propios del usuario" : "CATÁLOGO DE EJEMPLO, precios ficticios: sirve para comparar opciones, no para comprar";
      const stores = book.entries.length && quote.byStore.length > 1 ? [`Por tienda: ${quote.byStore.map((s) => `${s.store} ${s.total}`).join(" · ")}`] : [];
      return text(
        [`Cotización: ${quote.subtotal} ${quote.currency} (muebles ${quote.groups.furniture}, pisos ${quote.groups.floors}, eléctrico ${quote.groups.electrical}, agua y gas ${quote.groups.services})${quote.missingCount ? ` · INCOMPLETA: ${quote.missingCount} ítems sin precio` : ""} · ${source}${quote.staleCount ? ` · ${quote.staleCount} precios con más de 30 días` : ""}`, ...lines, ...stores].join("\n"),
        { currency: quote.currency, subtotal: quote.subtotal, groups: quote.groups, missingCount: quote.missingCount, staleCount: quote.staleCount, byStore: quote.byStore, ownPrices: book.entries.length > 0, lines: quote.lines },
      );
    },
  );

  server.registerTool(
    "prices_needed",
    {
      title: "Qué precios hacen falta",
      description: "Lista los renglones del presupuesto del mundo con lo que hay que comprar, su clave (key) y el precio que tienen hoy: tienda, fecha y si está viejo. Úsala antes de buscar precios: busca cada renglón en las tiendas del usuario (por ejemplo Homecenter y Madecentro) con tus propias herramientas de búsqueda y anota lo que encuentres con price_set, pasando la key tal cual.",
      inputSchema: { onlyMissing: z.boolean().default(false).describe("true = solo los que no tienen precio propio o lo tienen viejo") },
    },
    async ({ onlyMissing }) => {
      const world = store.load();
      const book = prices.load();
      const quote = await quoteWorld(world, activeProviders(book, providers), undefined, { today: today() });
      const seen = new Map<string, { key: string; description: string; category: string; qty: number; countedBy: string; status: string; store?: string; price?: number; seenAt?: string; ageDays?: number; url?: string }>();
      for (const l of quote.lines) {
        const key = needKey(l.need);
        const own = !!l.offer && book.entries.some((e) => e.id === l.offer!.sku);
        const age = own ? priceAgeDays(l.offer!.fetchedAt, today()) : undefined;
        const status = !own ? "falta" : age! > 30 ? "viejo" : "al día";
        const prev = seen.get(key);
        if (prev) { prev.qty += l.qty; continue; }
        seen.set(key, { key, description: l.description, category: l.category, qty: l.qty, countedBy: UNIT[l.need.unit], status, ...(own ? { store: l.offer!.store, price: l.offer!.price, seenAt: l.offer!.fetchedAt, ageDays: age, url: l.offer!.url } : {}) });
      }
      const all = [...seen.values()];
      const rows = onlyMissing ? all.filter((r) => r.status !== "al día") : all;
      const pending = all.filter((r) => r.status !== "al día").length;
      return text(
        [`${all.length} renglones; ${pending} sin precio propio al día. Moneda del libro: ${book.currency}.`, ...rows.map((r) => `[${r.status}] ${r.description} · se cuenta por ${r.countedBy}${r.store ? ` · ${r.price} en ${r.store} (${r.seenAt})` : ""}\n  key: ${r.key}`), "Anota cada precio con price_set { key, name, store, price, url }. Si la tienda lo vende por caja, rollo o paquete, pasa packSize con lo que trae."].join("\n"),
        { currency: book.currency, pending, rows },
      );
    },
  );

  server.registerTool(
    "price_set",
    {
      title: "Anotar un precio visto en una tienda",
      description: "Guarda en el libro de precios del usuario el precio de un renglón, tal como se vio en la tienda: nombre del producto, tienda, valor, enlace y fecha. La key sale de prices_needed. Anota solo precios que hayas visto de verdad en la página de la tienda o que el usuario te haya dado; nunca estimados. Con el primer precio propio, el presupuesto deja de usar el catálogo de ejemplo.",
      inputSchema: {
        key: z.string().describe("Clave del renglón, copiada de prices_needed"),
        name: z.string().describe("Nombre del producto como aparece en la tienda"),
        store: z.string().describe("Tienda: Homecenter, Madecentro, ferretería del barrio..."),
        price: z.number().positive().describe("Precio de la presentación que vende la tienda, en la moneda del libro, sin separadores"),
        packSize: z.number().positive().optional().describe("Si se vende por caja, rollo o paquete: cuántas unidades, piezas o metros trae"),
        url: z.string().url().optional().describe("Enlace al producto"),
        seenAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Día en que se vio el precio (AAAA-MM-DD). Por defecto, hoy"),
        currency: z.string().length(3).optional().describe("Moneda del libro (por defecto COP). Solo se puede cambiar mientras el libro está vacío"),
      },
    },
    async ({ key, name, store: shop, price, packSize, url, seenAt, currency }) => {
      const book = prices.load();
      if (currency && currency.toUpperCase() !== book.currency) {
        if (book.entries.length) throw new Error(`El libro ya tiene precios en ${book.currency}; no se mezclan monedas.`);
        book.currency = currency.toUpperCase();
      }
      const need = parseNeedKey(key);
      const entry = setPrice(book, need, { name, store: shop, price, packSize, url, seenAt: seenAt ?? today() });
      prices.save(book);
      const per = entry.unit === "pack" ? `${need.unit === "pack" ? "caja" : "paquete"}${packSize ? ` de ${packSize}` : ""}` : UNIT[entry.unit];
      return text(`Anotado: ${entry.name} a ${entry.price} ${book.currency} por ${per} en ${entry.store} (${entry.seenAt}). Guardado en ${prices.path}.`, { entry, path: prices.path });
    },
  );

  server.registerTool(
    "price_list",
    { title: "Ver los precios anotados", description: "Todos los precios propios del usuario: producto, tienda, valor, presentación, fecha y enlace.", inputSchema: {} },
    async () => {
      const book = prices.load();
      if (!book.entries.length) return text(`Aún no hay precios propios en ${prices.path}. El presupuesto usa el catálogo de ejemplo.`, { currency: book.currency, entries: [] });
      return text([`${book.entries.length} precios en ${book.currency}:`, ...book.entries.map((e) => `${e.id}: ${e.name} · ${e.price} por ${e.unit === "pack" ? `paquete${e.packSize ? ` de ${e.packSize}` : ""}` : UNIT[e.unit]} · ${e.store} · ${e.seenAt}${priceAgeDays(e.seenAt, today()) > 30 ? " (viejo)" : ""}${e.url ? ` · ${e.url}` : ""}`)].join("\n"), { currency: book.currency, entries: book.entries });
    },
  );

  server.registerTool(
    "price_remove",
    { title: "Borrar un precio anotado", description: "Quita un precio del libro del usuario por su id (ver price_list).", inputSchema: { id: z.string() } },
    async ({ id }) => {
      const book = prices.load();
      const gone = removePrice(book, id);
      prices.save(book);
      return text(`Quité el precio de ${gone.name} en ${gone.store}.${book.entries.length ? "" : " Ya no quedan precios propios: el presupuesto vuelve al catálogo de ejemplo."}`, { removed: gone });
    },
  );

  server.registerTool(
    "world_floor_plan",
    {
      title: "Plan de piso de una habitación",
      description: 'Devuelve el cálculo del piso definido en una habitación: piezas enteras y cortes, cajas, pega (tipo, kilos, sacos), boquilla, guardaescobas y avisos. El piso se define o cambia con world_command sobre la habitación: "piso de porcelanato 60 x 60", "trabado a un tercio", "junta 3", "quita el piso".',
      inputSchema: { roomId: z.string() },
    },
    async ({ roomId }) => {
      const room = store.load().rooms.find((r) => r.id === roomId);
      if (!room) throw new Error(`No existe la habitación "${roomId}".`);
      if (!room.floor) throw new Error(`${room.name} no tiene piso definido. Usa world_command con roomId y una orden como "piso de porcelanato 60 x 60".`);
      const { tiles, ...plan } = planFloor(room, room.floor);
      return text(
        [`${room.name}: ${plan.areaM2} m², ${plan.fullTiles} piezas enteras y ${plan.cutTiles} cortes.`, `Comprar ${plan.tilesToBuy} piezas (${plan.reservePct} % de reserva incluida): ${room.floor.piecesPerBox ? `${plan.boxes} caja(s) de ${plan.piecesPerBox}` : `unas ${plan.boxes} cajas si traen ${plan.piecesPerBox} piezas; world_quote calcula las cajas con la presentación real de la tienda`}.`, `Pega ${plan.adhesive.type}: ${plan.adhesive.kg} kg en ${plan.adhesive.bags25} saco(s) de 25 kg, ${plan.adhesive.trowel}.`, `Boquilla: ${plan.grout.kg} kg en ${plan.grout.bags2} bolsa(s) de 2 kg. Guardaescobas: ${plan.skirtingM} m.`, ...plan.notes].join("\n"),
        { spec: room.floor, plan, tileCount: tiles.length },
      );
    },
  );

  server.registerTool(
    "world_assembly",
    {
      title: "Instrucciones de armado",
      description: "Pasos para armar un mueble del mundo, en orden: qué piezas entran en cada paso, con qué herrajes y herramientas, dónde va cada herraje (con medidas) y qué comprobar. Tres niveles: guided (una pieza por paso, cada acción escrita; para quien nunca ha armado), normal y expert (solo orden y cantidades). Escribe además un manual imprimible (HTML) con un dibujo por paso y el plano de perforación de cada pieza. En el visor, el botón Armado lo muestra en 3D paso a paso.",
      inputSchema: { itemId: z.string(), level: z.enum(["guided", "normal", "expert"]).default("normal").describe("Nivel de detalle") },
    },
    async ({ itemId, level }) => {
      const world = store.load();
      const item = world.items.find((i) => i.id === itemId);
      if (!item) throw new Error(`No hay ningún mueble con id "${itemId}". Muebles: ${world.items.map((i) => i.id).join(", ") || "ninguno"}.`);
      if (item.kind === "appliance") throw new Error(`${item.name} es un electrodoméstico: viene armado y no tiene instrucciones de armado.`);
      const model = itemModel(item);
      const plan = buildAssemblyPlan(model, level);
      const base = store.path.replace(/(\.world)?\.json$/, "");
      mkdirSync(dirname(base), { recursive: true });
      const html = `${base}-armado-${item.id}-${level}.html`;
      writeFileSync(html, assemblyHtml(model, item.name, level));
      const letter = new Map(plan.parts.map((p) => [p.id, p.letter]));
      const lines = plan.steps.map((s) => [`${s.n}. ${s.title}${s.partIds.length ? ` [${s.partIds.map((id) => letter.get(id)).join(", ")}]` : ""}. ${s.text}${s.hardware.length ? ` Herrajes: ${s.hardware.map((h) => `${h.qty} × ${h.name}`).join("; ")}.` : ""}`, ...s.actions.map((a, i) => `   ${String.fromCharCode(97 + (i % 26))}) ${a}`), ...s.checks.map((c) => `   Comprobar: ${c}`)].join("\n"));
      const parts = plan.parts.map((p) => `${p.letter} ${p.name} × ${p.qty} (${p.size})`).join("; ");
      return text([`Armado de ${item.name}: ${plan.steps.length} pasos, unos ${plan.minutes} min. Nivel ${level}.`, `Piezas: ${parts}.`, `Herramientas: ${plan.tools.join(", ") || "ninguna especial"}.`, ...lines, `Manual imprimible en ${html}`].join("\n"), { ...plan, html });
    },
  );

  server.registerTool(
    "world_drilling",
    {
      title: "Plano de perforación",
      description: "Dónde va cada perforación de un mueble de tablero, pieza por pieza: qué herraje, diámetro, profundidad, en qué cara o canto y a qué distancia de cada borde. Sirve para pedir las piezas perforadas en la tienda o para marcar en casa. Sale de las mismas uniones con las que se cuentan los herrajes.",
      inputSchema: { itemId: z.string() },
    },
    async ({ itemId }) => {
      const world = store.load();
      const item = world.items.find((i) => i.id === itemId);
      if (!item) throw new Error(`No hay ningún mueble con id "${itemId}". Muebles: ${world.items.map((i) => i.id).join(", ") || "ninguno"}.`);
      if (item.kind === "appliance") throw new Error(`${item.name} es un electrodoméstico: no lleva plano de perforación.`);
      const model = itemModel(item);
      if (model.bars?.length) throw new Error(`${item.name} es una estructura de tubo: no lleva plano de perforación de tableros.`);
      const sheets = drillSheets(model);
      return text([`Perforaciones de ${item.name} (unión ${model.joinery}): ${sheets.length} planos.`, ...sheets.map((d) => [`${d.name}${d.copies > 1 ? ` × ${d.copies} iguales` : ""} · cara de ${d.width} x ${d.height} mm`, ...d.lines.map((l) => `  ${l}`)].join("\n"))].join("\n"), { sheets: sheets.map(({ marks, ...rest }) => ({ ...rest, holes: marks.length })) });
    },
  );

  server.registerTool(
    "world_cutplan",
    {
      title: "Despiece y plano de corte",
      description: "Acomoda todas las piezas de los muebles en tableros enteros (con ancho de disco y refilado), dice cuántos tableros comprar y escribe el despiece para la tienda: un HTML imprimible con lista de piezas, cantos y plano de corte, y un CSV.",
      inputSchema: { itemIds: z.array(z.string()).optional(), kerf: z.number().int().min(0).max(10).default(3), trim: z.number().int().min(0).max(50).default(10) },
    },
    async ({ itemIds, kerf, trim }) => {
      const world = store.load();
      const model = mergedModel(world, itemIds);
      if (!model.panels.length && !model.bars?.length) throw new Error("No hay muebles que cortar.");
      const plan = buildCutPlan(model, { kerf, trim });
      const base = store.path.replace(/(\.world)?\.json$/, "");
      mkdirSync(dirname(base), { recursive: true });
      writeFileSync(`${base}-despiece.html`, cutSheetHtml(model, world.name, { kerf, trim }));
      writeFileSync(`${base}-despiece.csv`, cutlistCsv(model));
      const lines = plan.totals.map((t) => `${t.sheets} tablero(s) de ${t.materialName} · ocupación ${t.usedPct} %`);
      for (const t of planBars(model.bars ?? []).totals) lines.push(`${t.bars} barra(s) de 6 m de ${t.profileName} · ${t.kg} kg · sobra ${t.wastePct} %`);
      if (plan.oversize.length) lines.push(`NO CABEN en un tablero: ${plan.oversize.map((o) => `${o.name} (${o.height} x ${o.width})`).join(", ")}`);
      // El mesón por metro no sale de un tablero: se pide aparte, por metros. Y cada calado, en su pieza, con sus medidas.
      const runs = countertopRuns(model);
      for (const r of runs) lines.push(`${r.name}: ${r.meters} m, en ${r.pieces.length} pieza(s) que corta la tienda: ${r.pieces.map((x) => `${x.name} ${x.length} x ${x.depth}`).join("; ")}`);
      const cutouts = model.panels.flatMap((p) => (p.cutouts ?? []).map((c) => `${p.name}: ${cutoutText(c)}`));
      if (cutouts.length) lines.push(`Calados: ${cutouts.join("; ")}`);
      return text([...lines, `Despiece en ${base}-despiece.html y ${base}-despiece.csv`].join("\n"), { totals: plan.totals, oversize: plan.oversize, sheets: plan.sheets.length, countertops: runs, cutouts: model.panels.filter((p) => p.cutouts?.length).map((p) => ({ panelId: p.id, name: p.name, cutouts: p.cutouts })), html: `${base}-despiece.html`, csv: `${base}-despiece.csv` });
    },
  );

  server.registerTool(
    "world_export_gltf",
    {
      title: "Exportar a Blender (glTF)",
      description: "Escribe el mundo completo como archivo .gltf (metros, Y arriba, nodos con nombre por habitación, muro y pieza) para abrirlo en Blender con File > Import > glTF 2.0.",
      inputSchema: { path: z.string().optional().describe("Ruta de salida; por defecto junto al archivo del mundo") },
    },
    async ({ path }) => {
      const world = store.load();
      const out = resolve(path ?? store.path.replace(/(\.world)?\.json$/, "") + ".gltf");
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, exportGltf(world));
      return text(`Exportado a ${out}. En Blender: File > Import > glTF 2.0.`, { path: out });
    },
  );
}
