import { describe, expect, it } from "vitest";
import {
  addOpening, addRoom, adjacentWall, attachRoom, buildPlan, createWorld, drawRoom, describeDrawnRoom, getRoom, moveWall, openingsThrough, previewRoom, roomProblem, snapToFaces,
  type Room, type WallSide, type World,
} from "../src/index.js";

/** La Cocina de 4000 x 3000 con el Baño de 1500 x 2200 al este y la puerta entre las dos. */
function scene(): World {
  const w = createWorld("Casa");
  addRoom(w, { name: "Cocina", width: 4000, depth: 3000, height: 2400, wallThickness: 150 });
  attachRoom(w, { name: "Baño", width: 1500, depth: 2200, to: "cocina", side: "east", shift: 0 });
  addOpening(w, "cocina", { wall: "east", type: "door", offset: 500, width: 800, height: 2050 });
  return w;
}

const footprint = (r: Room) => [r.origin[0] - r.wallThickness.west, r.origin[1] - r.wallThickness.north, r.origin[0] + r.width + r.wallThickness.east, r.origin[1] + r.depth + r.wallThickness.south];
/** Ninguna habitación pisa a otra, con sus muros; y ninguna banda de muro del plano se repite. */
function assertNoOverlap(w: World): void {
  for (let a = 0; a < w.rooms.length; a++) for (let b = a + 1; b < w.rooms.length; b++) {
    const A = footprint(w.rooms[a]), B = footprint(w.rooms[b]);
    const area = Math.max(0, Math.min(A[2], B[2]) - Math.max(A[0], B[0])) * Math.max(0, Math.min(A[3], B[3]) - Math.max(A[1], B[1]));
    expect(area, `${w.rooms[a].name} y ${w.rooms[b].name}`).toBe(0);
  }
  const bands = buildPlan(w).walls.map((x) => x.band);
  for (let a = 0; a < bands.length; a++) for (let b = a + 1; b < bands.length; b++) {
    const over = Math.max(0, Math.min(bands[a].x1, bands[b].x1) - Math.max(bands[a].x0, bands[b].x0)) * Math.max(0, Math.min(bands[a].z1, bands[b].z1) - Math.max(bands[a].z0, bands[b].z0));
    expect(over).toBe(0);
  }
}

describe("dibujar una habitación: escenario de referencia", () => {
  it("bajo el Baño, de x 4150 a 6000 y de z 2350 a 4000: comparte su muro oeste con la Cocina y su muro norte con el Baño", () => {
    const w = scene();
    // Oeste: x 4150 es la cara exterior del muro este de la Cocina (4000 + 150), con 3000 − 2350 = 650 en común; desde el norte de ese muro, 2350 − 0.
    // Norte: z 2350 es la cara exterior del muro sur del Baño (2200 + 150), con 1500 en común; desde el oeste de ese muro, 4150 − 4150 = 0.
    const { room, draft } = drawRoom(w, { x0: 4150, z0: 2350, x1: 6000, z1: 4000 });
    expect(room).toEqual({ id: "habitacion-3", name: "Habitación 3", origin: [4150, 2350], width: 1850, depth: 1650, height: 2400, wallThickness: { north: 0, east: 150, south: 150, west: 0 }, openings: [] });
    expect(draft.contacts).toEqual([
      { wall: "north", roomId: "bano", roomName: "Baño", side: "south", shift: 0 },
      { wall: "west", roomId: "cocina", roomName: "Cocina", side: "east", shift: 2350 },
    ]);
    // El muro sur del Baño llega hasta x 5800 (5650 + 150): 200 mm del muro norte quedan sin muro. El muro este de la Cocina llega hasta z 3150: 850 del oeste.
    expect(draft.bare).toEqual([{ wall: "north", length: 200 }, { wall: "west", length: 850 }]);
    expect(describeDrawnRoom(room, draft)).toBe("Habitación 3: 1850 x 1650 mm; comparte su muro norte con Baño y su muro oeste con Cocina. Ojo: 200 mm de su muro norte y 850 mm de su muro oeste quedan sin muro, porque el de la otra habitación no llega hasta allá.");
    expect(adjacentWall(w, room, "north")).toMatchObject({ room: { id: "bano" }, wall: "south" });
    expect(adjacentWall(w, room, "west")).toMatchObject({ room: { id: "cocina" }, wall: "east" });
    expect(adjacentWall(w, getRoom(w, "cocina"), "east")!.room.id).toBe("bano");
    assertNoOverlap(w);
    // Una puerta en su muro oeste (de 600, a 1000 de su izquierda, que mirando al oeste es el sur: z 2400…3000) se ve desde la Cocina.
    addOpening(w, room.id, { wall: "west", type: "door", offset: 1000, width: 600, height: 2050 });
    expect(openingsThrough(w, getRoom(w, "cocina"), "east").map((o) => [o.ownerRoomId, o.offset, o.width])).toEqual([["cocina", 500, 800], [room.id, 2400, 600]]);
  });

  it("encima de otra, encima de sus muros o con menos de 500 por dentro: no se crea nada y se dice por qué", () => {
    const w = scene();
    const before = JSON.stringify(w);
    expect(roomProblem(w, { x0: 3000, z0: 1000, x1: 5000, z1: 2000 })).toBe("Se monta sobre Cocina.");
    // Pegada al muro este de la Cocina pero 50 mm más adentro: sus muros pisarían el de la Cocina.
    expect(roomProblem(w, { x0: 4100, z0: 3200, x1: 6000, z1: 5000 })).toBe("Se monta sobre los muros de Cocina.");
    expect(roomProblem(w, { x0: 7000, z0: 0, x1: 7400, z1: 2000 })).toBe("Una habitación mide al menos 500 x 500 mm por dentro; esta mediría 400 x 2000.");
    expect(() => drawRoom(w, { x0: 3000, z0: 1000, x1: 5000, z1: 2000 })).toThrow("Se monta sobre Cocina.");
    expect(JSON.stringify(w)).toBe(before);
    // Suelta, lejos de todo: muros propios de 150 y el alto de siempre.
    const loose = drawRoom(w, { x0: 8000, z0: 0, x1: 11000, z1: 2500 });
    expect(loose.room).toMatchObject({ origin: [8000, 0], width: 3000, depth: 2500, height: 2400, wallThickness: { north: 150, east: 150, south: 150, west: 150 } });
    expect(describeDrawnRoom(loose.room, loose.draft)).toBe("Habitación 3: 3000 x 2500 mm, suelta.");
  });

  it("igual que attachRoom con los mismos números: mismo JSON salvo id y nombre, en los cuatro lados", () => {
    for (const side of ["north", "east", "south", "west"] as WallSide[]) {
      const a = scene(), b = scene();
      const base = getRoom(a, "cocina");
      // Al este, por debajo del Baño y con sitio para su muro norte (el sur del Baño acaba en z 2350).
      const shift = side === "east" ? 2500 : 700;
      const W = side === "east" ? 1200 : 1500, D = 1100;
      const made = attachRoom(a, { name: "Pegada", width: W, depth: D, height: 2400, to: "cocina", side, shift });
      const t = base.wallThickness[side];
      const [bx, bz] = base.origin;
      const rect = side === "east" ? { x0: bx + base.width + t, z0: bz + shift, x1: bx + base.width + t + W, z1: bz + shift + D }
        : side === "west" ? { x0: bx - t - W, z0: bz + shift, x1: bx - t, z1: bz + shift + D }
          : side === "south" ? { x0: bx + shift, z0: bz + base.depth + t, x1: bx + shift + W, z1: bz + base.depth + t + D }
            : { x0: bx + shift, z0: bz - t - D, x1: bx + shift + W, z1: bz - t };
      const drawn = drawRoom(b, rect, { name: "Pegada" });
      const strip = (r: Room) => ({ ...r, id: "x", name: "x" });
      expect(strip(drawn.room), side).toEqual(strip(made));
      expect(drawn.draft.contacts, side).toEqual([{ wall: ({ north: "south", south: "north", east: "west", west: "east" } as const)[side], roomId: "cocina", roomName: "Cocina", side, shift }]);
      expect(adjacentWall(b, drawn.room, drawn.draft.contacts[0].wall)!.room.id).toBe("cocina");
      assertNoOverlap(b);
    }
  });

  it("a 5 mm o menos de la cara exterior se ajusta a ella; más lejos, queda suelta con sus muros", () => {
    const w = scene();
    // Al sur de la Cocina: su cara exterior sur está en z 3150.
    expect(previewRoom(w, { x0: 0, z0: 3153, x1: 2000, z1: 5000 })).toMatchObject({ rect: { z0: 3150 }, contacts: [{ roomId: "cocina", side: "south", shift: 0 }], wallThickness: { north: 0 } });
    // A 20 mm: sus muros de 150 pisarían los de la Cocina.
    expect(roomProblem(w, { x0: 0, z0: 3170, x1: 2000, z1: 5000 })).toBe("Se monta sobre los muros de Cocina.");
    // A 300 (lo que suman los dos muros): queda suelta, y como sus muros quedan espalda con espalda, comparten muro de 300.
    const back = drawRoom(w, { x0: 0, z0: 3300, x1: 2000, z1: 5000 }).room;
    expect(back.wallThickness.north).toBe(150);
    expect(adjacentWall(w, back, "north")!.room.id).toBe("cocina");
    assertNoOverlap(w);
  });

  it("correr un muro compartido de una habitación dibujada se comporta como el de attachRoom", () => {
    const w = scene();
    const { room } = drawRoom(w, { x0: 0, z0: 3150, x1: 2000, z1: 5000 });
    const m = moveWall(w, room.id, "north", 300);
    expect(m.neighbor!.room.id).toBe("cocina");
    expect([getRoom(w, "cocina").depth, getRoom(w, room.id).depth]).toEqual([2700, 2150]);
  });

  it("el imán del dibujo: a las caras exteriores de los muros que hay y a su prolongación; si no, cada 10 mm", () => {
    const w = scene();
    expect(snapToFaces(w, 4163, 2338, 40)).toEqual({ x: 4150, z: 2350, guideX: 4150, guideZ: 2350 });
    // Lejos de la casa, x se alinea con la prolongación de la cara este del Baño (5800).
    expect(snapToFaces(w, 5790, 9004, 40)).toEqual({ x: 5800, z: 9000, guideX: 5800 });
    expect(snapToFaces(w, 7234, 9004, 40)).toEqual({ x: 7230, z: 9000 });
  });

  it("pegada por dos lados con el imán de 5 mm: el desplazamiento es el del rectángulo ya ajustado, el mismo de attachRoom", () => {
    const w = scene();
    // x 4153 se ajusta a 4150 (muro este de la Cocina) y z 2352 a 2350 (muro sur del Baño): el desplazamiento respecto al Baño es 0, no 3.
    const d = previewRoom(w, { x0: 4153, z0: 2352, x1: 6000, z1: 4000 });
    expect(d.rect).toEqual({ x0: 4150, z0: 2350, x1: 6000, z1: 4000 });
    expect(d.contacts).toEqual([
      { wall: "north", roomId: "bano", roomName: "Baño", side: "south", shift: 0 },
      { wall: "west", roomId: "cocina", roomName: "Cocina", side: "east", shift: 2350 },
    ]);
  });

  it("pegada a otra toma su alto; suelta, 2400", () => {
    const w = scene();
    getRoom(w, "cocina").height = 2600;
    expect(drawRoom(w, { x0: 0, z0: 3150, x1: 2000, z1: 5000 }).room.height).toBe(2600);
    expect(drawRoom(w, { x0: 9000, z0: 0, x1: 11000, z1: 2000 }).room.height).toBe(2400);
  });
});
