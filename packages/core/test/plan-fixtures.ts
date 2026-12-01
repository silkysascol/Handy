import { addBlock, addOpening, addRoom, attachRoom, createWorld, placeCabinet, type World } from "../src/index.js";

/** El escenario de referencia: Cocina con Baño al este, una puerta entre las dos, una ventana, una columna y un bajo. */
export function reference(): World {
  const w = createWorld("Casa");
  addRoom(w, { name: "Cocina", width: 4000, depth: 3000, height: 2400, wallThickness: 150 });
  attachRoom(w, { name: "Baño", width: 1500, depth: 2200, to: "cocina", side: "east", shift: 0 });
  addOpening(w, "cocina", { wall: "east", type: "door", offset: 500, width: 800, height: 2050 });
  addOpening(w, "cocina", { wall: "north", type: "window", offset: 1500, width: 1200, height: 1000, sill: 1000 });
  addBlock(w, "cocina", { name: "Columna", x: 2000, z: 1000, width: 300, depth: 300 });
  placeCabinet(w, { roomId: "cocina", wall: "north", offset: 0, name: "Bajo", params: { width: 800, height: 900, depth: 600 } });
  return w;
}
