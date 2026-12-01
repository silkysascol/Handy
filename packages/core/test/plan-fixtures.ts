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

/**
 * El escenario de referencia: Sala de 5000 x 4000 x 2400 con muros de 150, el Baño de 1500 x 2200 pegado al este, la puerta de 800 entre
 * las dos (en el muro este de la Sala, a 500 de la izquierda: z 500…1300), un bajo contra el muro sur y el Estudio suelto en (8000, 0).
 */
export function salaBano(): World {
  const w = createWorld("Casa");
  addRoom(w, { name: "Sala", width: 5000, depth: 4000, height: 2400, wallThickness: 150 });
  attachRoom(w, { name: "Baño", width: 1500, depth: 2200, to: "sala", side: "east", shift: 0 });
  addOpening(w, "sala", { wall: "east", type: "door", offset: 500, width: 800, height: 2050 });
  // Contra el muro sur, a 1000 de su izquierda (el este): x 3200…4200, z 3400…4000.
  placeCabinet(w, { roomId: "sala", wall: "south", offset: 1000, name: "Bajo", params: { width: 800, height: 900, depth: 600 } });
  addRoom(w, { name: "Estudio", width: 3000, depth: 3000, origin: [8000, 0] });
  return w;
}

