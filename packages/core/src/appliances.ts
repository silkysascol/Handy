import type { FurnitureModel } from "./model/index.js";
import { pointPosition } from "./electrical.js";
import type { AABB } from "./collision.js";
import { distanceToWall, frontDepth, itemBox, roomSpan, spanOnWall, blockBox, WALL_NAMES, type PlacedItem, type PointKind, type Room, type World, type WorldIssue } from "./world.js";

/**
 * Electrodomésticos: volúmenes con las medidas de costumbre que ocupan su sitio en la casa. No se fabrican
 * ni se cotizan; sirven para comprobar que caben, que les queda espacio al frente y que tienen sus conexiones cerca.
 */
export interface ApplianceSpec {
  label: string;
  /** Ancho, alto y fondo habituales, en mm. Se pueden cambiar al colocarlo. */
  width: number;
  height: number;
  depth: number;
  /** Conexiones que necesita a menos de un metro. */
  needs: PointKind[];
  /** Espacio libre al frente para abrirlo y usarlo. */
  clearance: number;
  /** Cómo pedir sus conexiones si faltan. */
  hint: string;
}

export const APPLIANCES: Record<string, ApplianceSpec> = {
  fridge: { label: "Nevera", width: 700, height: 1750, depth: 700, needs: ["outlet"], clearance: 900, hint: 'una toma: "toma a 1,2 m del piso" en ese muro' },
  range: { label: "Estufa de piso", width: 600, height: 900, depth: 600, needs: ["gas"], clearance: 800, hint: 'el gas: "punto de gas" en ese muro' },
  washer: { label: "Lavadora", width: 600, height: 850, depth: 600, needs: ["water", "drain", "outlet"], clearance: 700, hint: '"punto de lavadora" y una toma en ese muro' },
  dishwasher: { label: "Lavavajillas", width: 600, height: 850, depth: 600, needs: ["water", "drain", "outlet"], clearance: 900, hint: 'el agua y el desagüe del lavaplatos a menos de un metro, y una toma' },
  oven: { label: "Horno", width: 600, height: 600, depth: 550, needs: ["outlet"], clearance: 800, hint: 'una toma en ese muro' },
  microwave: { label: "Microondas", width: 500, height: 300, depth: 400, needs: ["outlet"], clearance: 0, hint: 'una toma en ese muro' },
  dryer: { label: "Secadora", width: 600, height: 850, depth: 600, needs: ["outlet"], clearance: 700, hint: 'una toma en ese muro' },
};

export const NEED_NAME: Record<string, string> = { outlet: "una toma eléctrica", water: "un punto de agua", drain: "un desagüe", gas: "un punto de gas" };

/** Conexiones que le faltan a un electrodoméstico de ese tipo: las que no tienen un punto a un metro o menos de su volumen visto en planta. */
export function missingConnections(room: Room, type: string, box: AABB): PointKind[] {
  const near = (kind: PointKind) => (room.points ?? []).some((p) => {
    if (p.kind !== kind) return false;
    const [x, , z] = pointPosition(room, p);
    const dx = Math.max(box.min[0] - x, 0, x - box.max[0]), dz = Math.max(box.min[2] - z, 0, z - box.max[2]);
    return Math.hypot(dx, dz) <= 1000;
  });
  return (APPLIANCES[type]?.needs ?? []).filter((k) => !near(k));
}

/** El "mueble" de un electrodoméstico: un solo volumen, sin piezas ni herrajes. */
export function applianceModel(item: Pick<PlacedItem, "name" | "params" | "appliance">): FurnitureModel {
  const { width, height, depth } = item.params;
  const spec = APPLIANCES[item.appliance?.type ?? ""];
  if (!spec) throw new Error(`No conozco el electrodoméstico "${item.appliance?.type}". Conozco: ${Object.values(APPLIANCES).map((a) => a.label.toLowerCase()).join(", ")}.`);
  if (width < 200 || height < 200 || depth < 200) throw new Error("Un electrodoméstico mide al menos 200 mm por lado.");
  return {
    id: `appliance-${item.appliance!.type}`, name: item.name, dims: { width, height, depth }, joinery: "minifix", panels: [], hardware: [], materials: [],
    fixtures: [{ id: "body", name: item.name, kind: "volume", box: { min: [0, 0, 0], max: [width, height, depth] } }],
    meta: { generator: "appliance", type: item.appliance!.type },
  };
}

/** Avisos de los electrodomésticos de una habitación: conexiones que faltan y poco espacio al frente. */
export function applianceIssues(world: World, room: Room): WorldIssue[] {
  const issues: WorldIssue[] = [];
  const items = world.items.filter((i) => i.roomId === room.id);
  for (const item of items.filter((i) => i.kind === "appliance")) {
    const spec = APPLIANCES[item.appliance?.type ?? ""];
    if (!spec) continue;
    const box = itemBox(room, item);
    // Conexiones: un punto del tipo que necesita, a menos de un metro de su volumen visto en planta.
    const missing = missingConnections(room, item.appliance!.type, box);
    if (missing.length) issues.push({ level: "warning", code: "missing-connection", itemId: item.id, roomId: room.id, message: `${item.name} no tiene ${missing.map((k) => NEED_NAME[k]).join(" ni ")} a menos de un metro en ${room.name}. Le hace falta ${spec.hint}.` });

    // Espacio al frente: hasta el muro de enfrente, una columna u otro mueble que tenga delante.
    if (spec.clearance > 0) {
      const front = (item.gap ?? 0) + frontDepth(item.params);
      const [s0, s1] = spanOnWall(room, item.wall, box);
      let free = roomSpan(room, item.wall) - front, what = "el muro de enfrente";
      const others = [...items.filter((o) => o.id !== item.id).map((o) => ({ name: o.name, box: itemBox(room, o) })), ...(room.blocks ?? []).map((b) => ({ name: b.name, box: blockBox(room, b) }))];
      for (const o of others) {
        if (o.box.max[1] <= box.min[1] || o.box.min[1] >= box.max[1]) continue;
        const [o0, o1] = spanOnWall(room, item.wall, o.box);
        if (Math.min(s1, o1) - Math.max(s0, o0) < 50) continue;
        const d = distanceToWall(room, item.wall, o.box) - front;
        if (d >= -1 && d < free) { free = Math.max(0, d); what = o.name; }
      }
      if (free < spec.clearance) issues.push({ level: "warning", code: "front-clearance", itemId: item.id, roomId: room.id, message: `Frente a ${item.name} quedan ${Math.round(free)} mm hasta ${what}; para abrir y usar hacen falta ${spec.clearance}.` });
    }
  }
  return issues;
}

export const applianceWall = (item: PlacedItem) => WALL_NAMES[item.wall];
