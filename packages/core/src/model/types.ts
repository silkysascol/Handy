import type { Millimeters } from "./units.js";

/** Tipos de material que Handy conoce. */
/** `countertop`: mesón que se compra por metro lineal y lo corta la tienda (postformado, granito, cuarzo). No sale de un tablero. */
export type MaterialKind = "board" | "edgeband" | "hardware" | "countertop" | "other";

export interface Material {
  id: string;
  name: string;
  kind: MaterialKind;
  /** Espesor en mm (tableros y tapacantos). */
  thickness?: Millimeters;
  /** Medida del formato comercial (tableros). */
  sheet?: { width: Millimeters; height: Millimeters };
  /** Color o decorado comercial, p.ej. "Blanco", "Roble Americano". */
  finish?: string;
  /** Referencia a textura (ruta o URL) para el visor 3D. */
  texture?: string;
  /** Solo mesones por metro: el largo más grande de una pieza y el fondo más grande que vende la tienda. */
  linear?: { maxLength: Millimeters; maxDepth: Millimeters };
}

/**
 * Calado de un mesón o de una cubierta: el hueco del lavaplatos o de la estufa de empotrar.
 * Se mide en la pieza: `x` a lo largo, desde su punta izquierda (mirándola desde el frente), e `y` hacia atrás, desde su canto del frente.
 * `width` va a lo largo de la pieza y `depth` hacia atrás. Las esquinas llevan radio `radius`, para que la caladora gire.
 */
export interface Cutout {
  kind: "sink" | "cooktop";
  x: Millimeters;
  y: Millimeters;
  width: Millimeters;
  depth: Millimeters;
  radius?: Millimeters;
}

/** Qué cantos llevan tapacanto. Se nombran mirando la cara de la pieza. */
export interface EdgeBanding {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
}

export type Grain = "along-height" | "along-width" | "none";

/** Posición y orientación de una pieza en el mueble (origen: esquina inferior-izquierda-trasera). */
export interface Placement {
  x: Millimeters;
  y: Millimeters;
  z: Millimeters;
  /** Eje perpendicular a la cara de la pieza: "x" costado, "y" piso/techo, "z" fondo/puerta. */
  normal: "x" | "y" | "z";
  /**
   * Eje por el que corre el largo (`height`) de la pieza. Por defecto: vertical ("y") en piezas de canto
   * ("x" y "z") y a lo ancho ("x") en piezas horizontales ("y"). Los costados de un cajón usan "z".
   */
  along?: "x" | "y" | "z";
}

export interface Panel {
  id: string;
  name: string;
  /** Largo (dirección de la veta si grain = along-height). */
  height: Millimeters;
  width: Millimeters;
  thickness: Millimeters;
  materialId: string;
  qty: number;
  grain: Grain;
  edgeBanding: EdgeBanding;
  edgeMaterialId?: string;
  placement?: Placement;
  /** Presente solo en piezas móviles (puertas, cajones, frentes abatibles). */
  motion?: MotionSpec;
  /** Cuando qty > 1: posición (y movimiento) de cada unidad. Si falta, todas comparten `placement`. */
  instances?: PanelInstance[];
  notes?: string;
  /**
   * Radio de las esquinas redondeadas. La pieza se corta rectangular en la tienda y se redondea después,
   * con plantilla. Solo aplica a piezas horizontales (cubiertas).
   */
  cornerRadius?: Millimeters;
  /** Cuáles se redondean: las dos del frente (mueble contra un muro) o las cuatro (mueble suelto). */
  roundedCorners?: "front" | "all";
  /** Huecos de la pieza: el del lavaplatos y el de la estufa de empotrar. Solo en mesones y cubiertas. */
  cutouts?: Cutout[];
}

export interface HardwareItem {
  id: string;
  name: string;
  qty: number;
  /** Categoría usada para buscar precios: "hinge", "cam-lock", "confirmat", "shelf-pin", ... */
  category: string;
  spec?: Record<string, string | number>;
}

/** Sistemas de unión soportados. Ver docs/modulos/muebles.md */
export type Joinery = "confirmat" | "minifix" | "dowel" | "pocket-screw";

export interface FurnitureModel {
  id: string;
  name: string;
  /** Medidas exteriores. */
  dims: { width: Millimeters; height: Millimeters; depth: Millimeters };
  joinery: Joinery;
  panels: Panel[];
  hardware: HardwareItem[];
  materials: Material[];
  /** Elementos que no son tablero pero ocupan lugar y se dibujan: tubos de colgar, etc. */
  fixtures?: Fixture[];
  /** Piezas de perfil metálico (patas, travesaños) de las estructuras de tubo. */
  bars?: Bar[];
  meta?: Record<string, unknown>;
}

export interface Fixture {
  id: string;
  name: string;
  /** "rod" es una barra de colgar; "volume" es el cuerpo de un electrodoméstico, que no se fabrica. */
  kind: "rod" | "volume";
  box: { min: [Millimeters, Millimeters, Millimeters]; max: [Millimeters, Millimeters, Millimeters] };
}

/** Cómo se mueve una pieza según su herraje. Lo anima el visor y lo usa la detección de colisiones. */
export type MotionSpec =
  | { kind: "hinge"; axis: "left" | "right" | "top" | "bottom"; maxAngleDeg: number; softClose?: boolean }
  | { kind: "slide"; direction: "front" | "left" | "right"; travel: Millimeters; loadKg?: number; softClose?: boolean }
  | { kind: "lift"; maxAngleDeg: number; loadKg?: number };

export interface PanelInstance {
  placement: Placement;
  motion?: MotionSpec;
}

/** Pieza de perfil metálico: `qty` unidades iguales, cada una con su caja para dibujarla. */
export interface Bar {
  id: string;
  name: string;
  profileId: string;
  length: Millimeters;
  qty: number;
  boxes: { min: [Millimeters, Millimeters, Millimeters]; max: [Millimeters, Millimeters, Millimeters] }[];
}
