# Sección: Espacios

> Hecho hasta ahora: habitaciones rectangulares con grosor por muro, puertas, ventanas y pasos; habitaciones contiguas que comparten muro (`attachRoom`, `adjacentWall`, `effectiveOpenings`); macizos (habitación en L, columnas, buitrones, muros bajos); pisos; electricidad, agua y gas; sol; cotas y arrastre en el visor; **plano 2D** con recintos (área libre y perímetro), descarga en SVG y **mover muros** sin mover lo de la casa; puertas con lado y sentido; herramientas del plano para poner aberturas y dibujar habitaciones; **recintos en L, T y U**, macizos que se editan en el plano, **muros interiores** y **trasladar una habitación** entera (ver abajo). Pendiente: puertas en muros interiores y en las caras de un recorte, despegar una habitación de su vecina, niveles e importación de escaneos.

Primera entrada del menú. Enfocada en **interfaz y medidas** para crear apartamentos, cuartos y casas: dibujar el mapa del lugar, definir grosor de muros, aberturas, puntos eléctricos, y traer habitaciones escaneadas.

## Objetivo

Que en minutos se tenga un plano fiel del lugar (medidas reales, muros con su grosor, puertas, ventanas, enchufes) sobre el que se diseñan muebles, se simula el sol y se exporta a Blender u otros programas.

## Funciones

### Dibujar el mapa

- Dibujar muros como polilíneas con **grosor por muro** (100, 150, 200, 300 mm o libre) y altura; muros interiores y exteriores con distinto grosor por defecto.
- Snapping ortogonal, a 45°, a extremos y a mitades; cotas en vivo mientras se dibuja.
- Entrada por teclado: "3600" fija la longitud del tramo, "@90" el ángulo.
- Puertas y ventanas sobre el muro: ancho, alto, antepecho, sentido de apertura y barrido.
- Niveles (pisos) y techos con altura; escaleras como volumen reservado en M1.
- Recintos detectados automáticamente a partir de muros cerrados: nombre, área y perímetro.

### Importar escaneos (LiDAR)

| Fuente | Formato | Contenido |
| --- | --- | --- |
| Apple RoomPlan (RoomScan, Canvas, apps propias) | JSON + USDZ | muros, puertas, ventanas, objetos con dimensiones |
| Polycam | glTF/OBJ/USDZ/PLY/LAS | malla o nube de puntos |
| 3D Scanner App, Scaniverse, Luma | OBJ/glTF/PLY | malla |
| Plano a mano | dibujo en la UI | fallback universal |

Al importar una malla sin semántica se proponen muros por detección de planos (RANSAC) y el usuario confirma o corrige con el editor de mapa.

### Puntos eléctricos e inferencia de canalización

- Colocar enchufes, interruptores, luces, tablero, salidas de TV/red, con alturas estándar del país (ver [arquitectura.md](arquitectura.md)).
- **Inferencia de conexión**: a partir de los puntos colocados y las reglas habituales de instalación, Handy estima **por dónde va probablemente la canalización** y cómo se agrupan los circuitos, con un nivel de confianza:
  - Trazados verticales desde cada punto hacia el cielo o el piso (según práctica del país: cielo en losa, piso en radier) y horizontales a altura de interruptores o sobre el cielo falso.
  - Agrupación de circuitos por tipo (iluminación, enchufes generales, cocina/lavado, aire acondicionado) y por recinto, con calibre y protección sugeridos.
  - Zonas "no perforar" dibujadas sobre el muro, útiles antes de colgar un mueble o una repisa.
  - Cada trazado se muestra como probable (verde), posible (amarillo) o desconocido (gris); el usuario puede confirmar con un detector de cables o fotos de obra y Handy aprende la regla para ese proyecto.
- Lista de materiales eléctrica (cajas, ductos, metros de cable estimados) para cotizar.

### Sanitaria y sol

Ver [arquitectura.md](arquitectura.md): trazado de desagües con pendientes y estudio solar según orientación y ubicación.

### Interacciones con muebles

- Snapping a muros y esquinas; colisión con barridos de puertas y ventanas.
- **Arrastre de medidas**: tirar de una cara del mueble cambia su tamaño y recalcula lista de corte y precio al instante.
- Comandos: "llena el hueco entre la ventana y el muro", "sube 10 cm", "dos módulos iguales".
- Modo proyección: mueble "fantasma" con cotas respecto a muros y techo.

## Modelo de datos

```ts
interface Space {
  id: string; name: string;
  levels: Level[];
  origin: { lat?: number; lon?: number; northAngle?: number };
}
interface Level { id: string; elevation: number; height: number; walls: Wall[]; openings: Opening[]; rooms: Room[]; electrical: ElectricalPoint[]; plumbing: PlumbingFixture[]; mesh?: string }
interface Wall { id: string; from: [number, number]; to: [number, number]; thickness: number; height: number; kind: "exterior" | "interior" | "partition"; material?: "brick" | "concrete" | "drywall" | "wood" | "block"; structural?: boolean }
interface Opening { id: string; wall: string; type: "door" | "window" | "pass"; offset: number; width: number; height: number; sill?: number; swing?: "in" | "out" | "slide" }
interface ElectricalPoint { id: string; type: "outlet" | "switch" | "light" | "panel" | "data" | "tv"; wall?: string; x: number; y: number; z: number; circuit?: string }
```

Todo en mm enteros, Y arriba.

## Preguntas abiertas

- Orientación del norte en escaneos: pedir brújula o marcarla a mano.
- Precisión LiDAR (±1–2 cm): avisar y dejar margen.
- Práctica eléctrica por país (canalización por losa vs. por piso vs. por cielo falso) como dato configurable.

## Muebles sueltos en el cuarto

Un mueble se coloca siempre respecto a un muro: a cuánto queda de su extremo izquierdo (`offset`) y, si no va pegado, a cuánto queda su espalda del muro (`gap`). Sin `gap` va contra el muro. Con `gap` queda suelto, mirando hacia donde mira ese muro. Así una mesa, una isla o una estantería exenta usan las mismas órdenes, cotas y revisiones que un armario.

| Quieres | Dices |
| --- | --- |
| Crear algo en el centro, con la habitación seleccionada | "mesa de tubo de 120 x 75 x 60", "isla de 180 x 90 x 60 con 4 cajones" |
| Crearlo contra un muro, desde la habitación | "armario de 80 x 200 x 50 contra el muro sur" |
| Crearlo separado, desde un muro | "mesa de tubo de 120 x 75 x 60 separada 80 cm", "... a 1 m del muro" |
| Separarlo o juntarlo | "sepáralo 60 cm", "aléjalo 20 cm", "acércalo 20 cm", "pégalo al muro" |
| Centrarlo | "en el centro del cuarto" |
| Girarlo sin moverlo de sitio | "gíralo", "gíralo a la izquierda", "dale media vuelta" |
| Llevarlo a otro muro | "pásalo al muro este" |

Con el mouse: arrastrar de lado lo mueve por su muro; arrastrar hacia adentro lo despega. Un mueble pegado necesita un tirón de 20 cm para soltarse, y uno colgado no se suelta. Hay imán al muro, al centro del cuarto y al muro de enfrente. Las flechas arriba y abajo lo alejan o lo acercan; R lo gira. Las estructuras de tubo, que son huecas, se agarran por cualquier parte de su volumen.

Al seleccionarlo, las cotas muestran también la distancia a su muro y al de enfrente.

Revisiones nuevas en `checkWorld`:

- `tight-passage`: entre un mueble suelto y un muro u otro mueble queda un paso de 150 a 600 mm. Lo mínimo para pasar son 600 y lo cómodo 800. Menos de 150 no se considera pasillo.
- `door-clearance`: un mueble deja menos de 900 mm frente a una puerta o un paso.
- `blocks-door` y `blocks-window` ahora miran los cuatro muros, no solo el del mueble: uno en esquina también puede tapar la puerta del muro vecino.

Límites: los muebles miran a uno de los cuatro muros; no hay ángulos libres. No se modela el barrido de la hoja de las puertas del cuarto.

## Habitaciones en L, columnas y buitrones

Una habitación sigue siendo un rectángulo con cuatro muros, pero puede tener **macizos** dentro: volúmenes del color del muro que ocupan piso. Con eso se resuelven los casos reales sin cambiar el resto del modelo:

| Caso | Cómo se dice, con la habitación seleccionada |
| --- | --- |
| Habitación en L | "recorta la esquina noreste 2 x 1,5 m" |
| Columna suelta | "columna de 30 x 30 a 2 m del muro oeste y 1 m del muro norte" |
| Columna o mocheta contra un muro | "columna de 30 x 30 pegada al muro sur a 1,5 m del muro este" |
| Buitrón o ducto en una esquina | "buitrón de 60 x 40 en la esquina suroeste" |
| Muro bajo o poyo | "muro bajo de 150 x 12 a 2 m del muro norte" (90 cm de alto si no se dice otro) |

Las medidas son ancho (de oeste a este) por fondo (de norte a sur). Lo que no se diga queda centrado. Las esquinas son noroeste, noreste, suroeste y sureste.

Con el macizo seleccionado (clic en la vista o en la lista): "muévela 20 cm al este", "a 1 m del muro norte", "céntrala", "40 x 60", "alto 1 m", "hasta el techo", "quítala". Las flechas la mueven 10 mm hacia el punto cardinal; con Mayús, 100. Las cotas muestran la distancia a los cuatro muros.

Qué cambia con un macizo:

- **Piso**: el área libre baja; las baldosas que quedan debajo no se cuentan y las que lo bordean se marcan como recortes, una baldosa entera cada una. El guardaescobas suma sus caras.
- **Muros**: el tramo que tapa deja de estar libre para muebles.
- **Muebles**: `hits-block` si un mueble se mete en él; cuenta como obstáculo al abrir puertas y cajones, y para el aviso de pasillo angosto.
- **Reglas**: no puede cruzarse con otro macizo, salirse de la habitación, ocupar más del 60 % de ella ni tapar una puerta o una ventana. Un muro bajo sí puede ir bajo el antepecho de una ventana.
- **Exportación**: sale a Blender como un volumen más del grupo de muros.

Límites: los macizos son rectangulares y alineados con los muros. No hay muros inclinados ni curvos. Las caras de una esquina cerrada (o de cualquier recorte) no admiten todavía puertas ni ventanas, y un mueble contra una de esas caras se coloca como mueble suelto, con su separación del muro. Ver también "Recintos en L, T y U, muros interiores y trasladar".

## Electricidad: tomas, interruptores, datos y luces

Cada habitación puede tener puntos eléctricos. Los de pared (toma, interruptor, datos) tienen muro, distancia desde la izquierda y altura; las luces van en el techo, por distancia a los muros oeste y norte.

| Quieres | Dices | Sale |
| --- | --- | --- |
| Una toma, con un muro seleccionado | "toma a 1 m de la izquierda" | a 300 mm del piso |
| Varias en un muro | "3 tomas" | repartidas parejo |
| Toma sobre mesón | "toma de mesón a 60 cm de la derecha" | a 1100 mm, con protección GFCI |
| Interruptor | "interruptor" | a 1100 mm, junto a la puerta de ese muro, a 15 cm del vano |
| Datos o TV | "toma de tv a 1 m de la derecha a 1,2 m del piso" | donde digas |
| Luces, con la habitación seleccionada | "2 luces", "luz a 1 m del muro norte y 2 m del muro oeste" | en el techo, repartidas por el lado largo |
| Tomas automáticas, con la habitación seleccionada | "reparte las tomas" | una cada 3,6 m de muro libre como máximo |
| Las tomas de una cocina, al armarla sobre un muro | "cocina con nevera y tomas" | una detrás de cada aparato nuevo y las del mesón, con protección GFCI |

Con un punto seleccionado: "muévela 20 cm a la derecha", "a 1,1 m del piso", "súbela 10 cm", "con protección", "quítala". Las flechas hacen lo mismo de a 10 mm.

Lo que Handy hace con eso:

- **Franjas de no perforar.** Sobre cada toma e interruptor se dibuja una franja roja de 20 cm de ancho, de piso a techo: por ahí suele subir o bajar la tubería. Si un mueble alto o colgado se fija al muro sobre una franja, avisa (`drill-band`). Dos puntos en la misma vertical dan un solo aviso por mueble, con los dos nombres.
- **Puntos tapados.** Si un mueble queda delante de una toma o un interruptor, avisa (`point-covered`). Para un interruptor dice que no se podrá accionar. Hay una excepción: la toma que queda detrás de un electrodoméstico empotrado en ese mueble, como el horno dentro de "Bajo horno". Es la toma de ese aparato y el mueble ya lleva su recorte. Si ese mueble va colgado, sigue el aviso de no perforar en la vertical de la toma.
- **Zonas húmedas.** En cocina, baño, lavadero, patio y similares, las tomas salen con protección de falla a tierra (GFCI).
- **Reparto de tomas.** "reparte las tomas" recorre los tramos libres de muro (sin puertas, columnas ni muebles) y pone las necesarias para que ningún punto del muro quede a más de 1,8 m de una.
- **Tomas de la cocina.** La orden "cocina", con "y tomas" o "con tomas", pone las de sus aparatos y las del mesón. Las reglas están en [muebles.md](muebles.md), "Tomas de la cocina". "toma de cocina a 1 m de la izquierda" es otra cosa: una toma suelta en ese muro.
- **No deja** poner un punto dentro de una puerta o una ventana, ni en un tramo tapado por una columna, ni una luz dentro de una columna.
- **Costo.** Cada habitación con puntos suma al presupuesto: tomas, interruptores, rosetas, una caja por punto, y un estimado de tubería y cable. La tubería se estima desde cada punto hasta el techo y de ahí a la luz más cercana; el cable son tres hilos por tubo más un 10 %.

Importante: son alturas y distancias de práctica común, no una revisión de norma (RETIE, NTC 2050). No hay tablero, circuitos ni cálculo de cargas. La instalación la define y la valida un electricista; Handy sirve para planear dónde van las cosas, no perforar donde no toca y saber cuánto material comprar.

## Sol: por dónde entra, a qué hora y cuánto

Handy calcula dónde está el sol en tu ciudad a cualquier fecha y hora, y lo cruza con las ventanas de la casa.

Primero hay que decirle dos cosas, con cualquier cosa seleccionada:

- **Dónde está la casa:** "estamos en Bogotá", o "latitud 4,7 longitud -74,1". Conoce las principales ciudades de Colombia y varias capitales.
- **Hacia dónde mira:** el "muro norte" del modelo es solo un nombre. Si en la realidad mira a otro lado, dilo: "el muro norte mira al este". Sin eso, Handy supone que mira al norte.

Después:

| Quieres | Haces |
| --- | --- |
| Ver el sol ahora | botón **Sol** |
| Ver una hora | "sol a las 3 pm", o mueve el control de hora |
| Ver una fecha | "sol el 21 de junio a las 9", o los botones 21 jun, 21 mar, 21 dic |
| Ocultarlo | "quita el sol" |

Qué muestra:

- **En la vista:** una mancha amarilla en el piso donde toca el sol que entra por cada ventana, y la luz de la escena puesta donde está el sol.
- **En la habitación seleccionada:** las horas de sol directo de cada ventana en junio, marzo y diciembre, con el punto cardinal al que mira.
- **Para tu IA** (`world_sun`): por ventana, horas de sol, de qué hora a qué hora, hasta dónde entra y sobre qué muebles cae. Avisa del sol de tarde por ventanas al oeste, que es el que más calienta, y de muebles asoleados, que se decoloran.

Cómo se calcula: posición solar con las fórmulas de la NOAA (error menor de un grado), comprobada en las pruebas contra la altura del sol al mediodía en Bogotá y Buenos Aires en los solsticios. Las horas de sol se muestrean cada 10 minutos.

Límites: no cuenta edificios vecinos, árboles, aleros, balcones ni cortinas. El grosor del muro no recorta la mancha. Solo estudia ventanas, no puertas. La mancha se dibuja en el piso, aunque haya un mueble encima.

## Agua, desagüe y gas

Son puntos de pared como las tomas: tienen muro, distancia desde la izquierda y altura, se seleccionan, se mueven y se quitan igual, y cada uno lleva su franja de no perforar.

Con un muro seleccionado, lo más cómodo es pedir el conjunto de un aparato:

| Dices | Sale |
| --- | --- |
| "punto de lavaplatos a 1,5 m de la izquierda" | agua a 550 mm y desagüe a 500 mm |
| "punto de lavamanos" | agua a 550 y desagüe a 500 |
| "punto de lavadora" | agua a 1100 y desagüe a 900 |
| "punto de lavadero" | agua a 1100 y desagüe a 500 |
| "punto de sanitario" | agua a 200; el desagüe va en el piso y no se dibuja |
| "ducha a 1 m de la derecha" | mezclador a 1100 y salida a 2000 |
| "calentador" | agua y gas a 1300 |
| "punto de estufa" o "punto de gas" | gas a 700 |

"con agua caliente" agrega el segundo punto de agua. También hay puntos sueltos: "punto de agua", "desagüe a 1,2 m de la izquierda", "punto de gas a 1,3 m del piso". "toma para la lavadora" es una toma eléctrica; "punto de lavadora" es el agua y el desagüe.

Avisos:

- `service-drawers`: un mueble con cajones delante de un punto de agua o desagüe. Chocan con el sifón: ese módulo debe ser de puertas.
- `service-shelf`: un mueble con repisa delante de un desagüe.
- `gas-enclosed`: un punto de gas dentro de un mueble cerrado. La válvula debe quedar a la mano y ventilada.
- `gas-near-electric`: una toma o un interruptor a menos de 50 cm de un punto de gas.
- `outlet-near-water`: una toma sin protección GFCI a menos de 60 cm de un punto de agua.
- `drill-band`: un mueble colgado o alto que se fija sobre la vertical de un punto.

Un gabinete de puertas delante del lavaplatos no da aviso: es lo que se espera.

Costo: por cada punto de agua una llave angular con acople, por cada desagüe un sifón, y por cada punto de gas una válvula con manguera. Van en un grupo aparte, "Agua y gas". La tubería no se estima.

Límites: son alturas de práctica común, no una revisión de norma, y las confirma quien instala. No hay redes, diámetros, pendientes ni ventilación de gas. Los desagües de piso (sanitario, ducha, sifón de piso) no se modelan.

## Plano 2D y mover muros

En el visor, la sección **Espacios** muestra la casa vista desde arriba, con el norte del modelo arriba. Lo dibuja el motor (`planSvg`), y es el mismo plano que entrega el MCP (`world_plan`) y que baja el botón **Descargar plano**.

Qué se ve:

- **Muros** con su grosor. Los muros norte y sur cruzan las esquinas y los este y oeste van entre ellos, así las esquinas quedan cerradas aunque cada muro tenga otro grosor. Un muro compartido se dibuja una vez: de un lado mide 0 y lo pone la otra habitación.
- **Puertas**: el hueco de lado a lado del muro, la hoja abierta a 90° y su barrido, según su bisagra y hacia dónde abre (ver "Puertas con lado y sentido"). Una corrediza lleva su hoja recta a trazos, pegada al muro del lado hacia donde corre, sin arco. Si algo queda donde abre la hoja, el barrido se pinta de color de aviso. **Ventanas**: el hueco con tres líneas finas. **Pasos**: el hueco con sus dos bordes.
- **Macizos** como muro; un muro bajo, con otro trazo. **Muebles** con su huella y una línea gruesa en el frente; los colgados, a trazos; una isla o una mesa suelta, donde está. **Puntos** con un símbolo por tipo: toma, interruptor, datos, luz, agua, desagüe y gas.
- **Cotas**: el largo por dentro de cada muro, por fuera, a 300 mm del muro. Como una habitación es un rectángulo, si por fuera de un muro hay otra habitación (un muro compartido o una vecina muy cerca), esa cota no se repite: ya está en el muro de enfrente. Si los dos lados están tapados, va por dentro, una vez.
- **Recintos**: cada habitación con su nombre, sus m² libres y su perímetro, por ejemplo "Cocina · 11,91 m²" y debajo "perímetro 14,00 m". La etiqueta busca un sitio libre dentro del piso. El nombre de un mueble va donde no lo tapa un alto colgado encima (en un bajo, la franja de su frente) y lejos de los símbolos de los puntos; si no cabe, no se escribe.
- El nombre del mundo, una barra de 1 m, la escala de impresión (para que quepa en una hoja) y la flecha del norte, que sigue la orientación real si se dio ("el muro norte mira al este").

**Área libre**: el rectángulo menos los macizos, en m² con dos decimales. **Perímetro**: el contorno del piso libre. Lo cambian los macizos pegados a un muro (o pegados a otro macizo que toca el muro): una columna pegada al muro suma sus dos lados. Una columna suelta no lo cambia (es un hueco en el piso, no el borde). Una esquina recortada cambia la forma, pero el contorno de una L mide lo mismo que el rectángulo.

En el plano:

| Haces | Pasa |
| --- | --- |
| Clic | Selecciona el muro, la puerta, el mueble, el macizo, el punto o la habitación (también sobre su nombre); en vacío, nada. La barra de órdenes queda en esa selección. |
| Rueda | Acerca y aleja alrededor del puntero. |
| Arrastrar en vacío | Mueve la vista. **Ver todo** encuadra la casa. |
| Arrastrar un muro de la habitación seleccionada, o el muro seleccionado | Lo corre en perpendicular, cada 10 mm, con la medida en vivo. Si tiras más allá de lo que cabe, se queda en lo más que cabe hacia ese lado y dice por qué. Esc cancela; un solo Deshacer lo devuelve. |
| Flechas con un muro seleccionado | Lo corren 10 mm (con Mayús, 100) hacia el lado de la flecha. |
| Flechas con un mueble, una puerta o un punto de muro | Lo mueven a lo largo de su muro hacia donde apunta la flecha en la pantalla; un mueble suelto se aleja o se acerca a su muro. Lo que el plano no muestra, como subir o bajar, no se toca. Los macizos y las luces van al norte, sur, este u oeste. |
| Arrastrar una puerta o ventana seleccionada | La mueve por su muro. |
| Botones **Seleccionar**, **Puerta**, **Ventana**, **Paso**, **Habitación** (teclas V, P, W, A y H) y, debajo, **Recorte** y **Muro** (C y M) | Escogen la herramienta. La activa se ve marcada y el puntero cambia. Esc vuelve a Seleccionar. Ver "Herramientas del plano" y "Recintos en L, T y U, muros interiores y trasladar". |
| Arrastrar un macizo seleccionado (o uno de la habitación seleccionada), o uno de sus tiradores | Lo mueve o lo estira, cada 10 mm, con imán y cotas hasta los cuatro muros. Un recorte no se despega de su muro. |
| Arrastrar el piso de la habitación seleccionada | La traslada entera, con lo que tiene dentro. Flechas: 10 mm (con Mayús, 100). |
| F y Mayús+F con una puerta seleccionada | F cambia la bisagra de lado; Mayús+F la abre al otro lado. |

Las teclas de una letra funcionan cuando no estás escribiendo en la barra de órdenes. Un clic que selecciona deja la barra lista para escribir: Esc la suelta (si está vacía) y las teclas vuelven a servir.

Con palabras, con el muro seleccionado: "corre el muro 30 cm hacia afuera", "agranda 30 cm", "empuja el muro 30 cm", "sácalo 30 cm", "corre el muro 20 cm hacia adentro", "achica 20 cm", "mete el muro 20 cm", "corre la pared 30 cm hacia afuera", "corre el muro 10 mm al este" y "que la habitación mida 4 m de ancho" (desde el muro este u oeste; el fondo, desde el norte o el sur). La medida solo cambia cuando la frase habla de la habitación: sin sujeto, con "la habitación", "el cuarto", "la pieza" o su nombre. "Que la puerta mida 90 cm de ancho" o "que el armario tenga 50 cm de fondo" siguen siendo de la puerta o del mueble, y "que la cocina tenga 60 cm de fondo" pide la cocina de muebles aunque la habitación se llame Cocina. "De largo" no corre nada: el largo de un muro cambia corriendo los muros de sus extremos, y la respuesta dice cuáles. "Agranda el cuarto 50 cm" corre el muro seleccionado, pero "mueve el cuarto 1 m al norte" no corre nada: trasladar es con la habitación seleccionada ("muévela 1 m al norte"). Con la habitación seleccionada, "llámala Estudio", "nombre Cocina" o "renómbrala Baño social" le cambian el nombre. "plano", "vista de planta" y "vista 2d" llevan al plano; "vista 3d", a la vista 3D.

### Qué hace correr un muro (`moveWall`)

- Corre la **cara interior** del muro: positivo hacia afuera (la habitación crece), negativo hacia adentro.
- **Nada de la casa se mueve**, salvo lo que va en ese muro: sus puertas y ventanas, sus puntos y los muebles pegados a él. Si el muro corrido es el norte o el oeste, cambia el origen de la habitación y se ajustan las medidas que se toman desde ese lado (la distancia desde la izquierda en el muro de al lado, la `x` o la `z` de macizos y luces), para que todo quede en su sitio. Un mueble suelto con separación de ese muro se queda donde está y su separación cambia lo que se corrió.
- **Muro compartido**: se corre para las dos habitaciones; la vecina se achica o se agranda lo mismo y siguen compartiéndolo. La puerta entre las dos se va con el muro. Da lo mismo correrlo desde una que desde la otra.
- **Si algo deja de caber, no cambia nada** y dice por qué y hasta dónde sí se puede, en una frase: "Así el muro este quedaría cruzando Armario: muévelo antes o corre el muro hasta 400 mm hacia adentro." Cuenta como no caber: un mueble, una abertura, un macizo, un punto o una luz que el muro cruzaría; un mueble pegado que quedaría más hondo que el cuarto; una habitación (o la vecina) por debajo de 500 mm; montarse sobre otra habitación; muebles que quedarían encimados, metidos en un macizo o tapando una puerta; dos habitaciones que quedarían pegadas sin ser vecinas (su muro pasaría a ser uno y correrlo de vuelta movería a las dos); y dejar sin muro un tramo de un muro de grosor 0, el que pone la vecina. Lo que ya estaba mal antes no impide correrlo.
- El piso se recalcula solo con las medidas nuevas. De ida y de vuelta, el mundo queda igual.

Límites de esta parte:

- En la sección Objetos el teclado no cambia la casa (Deshacer sí funciona).
- Un muro que da a dos habitaciones no se corre todavía ("No se puede correr: el muro este de Cocina da a 2 habitaciones (Baño y Ropas)"), ni desde un lado ni desde el otro. En el plano sí lleva los huecos de las puertas de las dos, y cada una cuenta para la habitación. Fuera del plano, en cambio, ese muro solo ve las puertas guardadas en la primera de las dos: los tramos libres, el aviso de puerta tapada, la cocina automática y el panel del muro ("Compartido con") no cuentan las de la segunda. Pasa igual con una habitación pegada con `attachRoom` o dibujada en el plano bajo dos habitaciones: conviene guardar la puerta en la habitación del lado que solo da a una.
- Un muro de grosor 0 que la vecina no cubre entero queda abierto en el plano, igual que en 3D.
- Si dos habitaciones tienen cada una su propio muro en el lado que comparten, cada una dibuja su mitad.

## Puertas con lado y sentido

Cada puerta guarda dos cosas más, solo si se dicen:

- **Bisagra** (`hinge`): `left` o `right`, mirando el muro desde dentro de la habitación que guarda la puerta. Sin valor, a la izquierda. En una corrediza dice hacia qué lado corre la hoja.
- **Sentido** (`swing`): `in` abre hacia dentro de la habitación que la guarda; `out` hacia afuera, es decir, hacia la vecina si el muro es compartido o hacia el exterior; `slide` es corrediza, sin barrido. Sin valor, hacia dentro.

Una casa de antes, sin estos campos, se ve, se revisa y se describe igual que siempre. Ventanas y pasos no tienen bisagra ni sentido: pedírselos es un error ("Solo las puertas tienen bisagra y sentido de giro: una ventana no abre.").

Una puerta de un muro compartido se guarda una vez. Vista desde la vecina, todo va al revés: lo que para la dueña es "hacia dentro con la bisagra a la izquierda", para la vecina es "hacia afuera con la bisagra a la derecha". Así lo dan `effectiveOpenings` y `openingsThrough`, y el barrido es el mismo mirado desde cualquiera de las dos. Correr un muro conserva la bisagra y el sentido: la puerta se va con el muro.

### Barrido y aviso `door-swing`

El barrido de una puerta que gira (`doorSweep`) es el cuarto de círculo de radio igual a su ancho, con centro en la bisagra, en la cara del muro del lado hacia donde abre, dentro de la habitación hacia donde abre. Es el mismo arco que dibuja el plano. Una corrediza no barre. Una puerta que abre hacia afuera en un muro sin vecina abre al exterior y no se revisa.

`checkWorld` avisa (`door-swing`, nivel aviso) una vez por cada par. El aviso trae en `doors` la puerta o las dos puertas de las que habla (la habitación que la guarda y su id): con una puerta seleccionada, el panel muestra sus avisos.

- Un mueble, un electrodoméstico o un macizo de esa habitación que queda dentro del barrido, en planta, y por debajo de lo alto de la puerta (lo colgado por encima de la puerta no cuenta): "Bajo 2 queda donde abre la puerta del muro este de Cocina: la puerta no abre entera. Cambia el lado de la bisagra, que abra hacia afuera, hazla corrediza o mueve el mueble."
- Dos puertas cuyos barridos se cruzan en la misma habitación: "La puerta del muro este y la del muro sur de Cocina chocan al abrir." Dos puertas lado a lado que solo se tocan en una línea no chocan.

Es solo un aviso: no impide poner muebles ni correr muros. La cocina automática sí lo respeta: su fila, sus altos, la nevera y la torre no se ponen donde barre una puerta (en la franja de 618 mm de los bajos, o de 368 de los altos, junto a su muro), y la isla guarda 900 mm o el ancho de la hoja frente a cada puerta. En la cocina en L, si una puerta barre la esquina donde iría el esquinero, la L no se arma en esa esquina y lo dice ("…el esquinero quedaría donde abre una puerta"); si no se pidió esquina, prueba la otra. `freeWallRuns` lo descuenta solo si se le pide con `swingDepth`; la descripción del mundo sigue dando los tramos de siempre.

### Con palabras

Con una **puerta** seleccionada:

| Dices | Pasa |
| --- | --- |
| "que abra hacia afuera", "ábrela hacia fuera", "que la puerta abra para afuera" | Abre hacia la vecina o hacia el exterior. |
| "que abra hacia adentro", "para dentro", "hacia la cocina" (la dueña) | Abre hacia dentro de la habitación que la guarda. |
| "que abra hacia el baño" (el nombre de una de las dos) | Abre hacia esa habitación. Gana el nombre exacto, y si no, el más largo dicho: con Sala y Sala de estar, "hacia la sala de estar" es la segunda. Si las dos coinciden igual, pregunta. |
| "que abra para el otro lado" | Cambia el sentido. A una corrediza le dice que primero gire. |
| "bisagra a la derecha", "bisagra derecha", "bisagra del lado izquierdo", "la bisagra va a la derecha", "cambia la bisagra", "cambia el lado", "voltéala" | La bisagra, mirando desde la habitación que la guarda. |
| "corrediza", "que sea corrediza", "puerta corredera" | Corrediza. Si hacia su lado no hay muro para toda la hoja, la respuesta lo dice y el plano dibuja la hoja solo hasta el extremo del muro. |
| "batiente", "que gire" | Vuelve a girar, hacia dentro. |

La respuesta dice cómo quedó: "Puerta del muro este: abre hacia Baño, bisagra a la derecha mirando desde Cocina." Con una medida o un sitio en la misma frase ("hazla corrediza de 90 x 210") hace las dos cosas; si una no se puede, no cambia nada. Con una ventana o un paso, esas frases responden que solo las puertas abren. Con un mueble seleccionado, "bisagra" y "puertas" siguen siendo del mueble.

Al crear, con un muro seleccionado: "puerta de 80 x 205 a 1 m de la izquierda que abra hacia afuera", "... con bisagra a la derecha", "puerta corrediza de 90 x 210 centrada". "Que abra hacia la cocina" no pide la cocina de muebles.

## Herramientas del plano

En Espacios, con el plano, la barra de herramientas tiene **Seleccionar** (V, la de siempre), **Puerta** (P), **Ventana** (W), **Paso** (A) y **Habitación** (H), y debajo **Recorte** (C) y **Muro** (M), que se explican en la sección siguiente. En una ventana angosta cada fila se parte en dos. Solo existen en el plano: en 3D, en Muebles y en Objetos no hacen nada, y al salir del plano se vuelve a Seleccionar.

**Puerta, Ventana y Paso.** Al pasar sobre un muro se ve una abertura fantasma de la medida por defecto (puerta 800 x 2050, ventana 1200 x 1000 con antepecho 1000, paso 900 x 2100), centrada en el puntero a lo largo del muro, con imán cada 10 mm y a los extremos del muro y a los bordes de las otras aberturas, y las cotas hasta los dos extremos del muro. Una puerta fantasma muestra su arco: abre hacia la habitación del lado del muro donde está el puntero (la mitad del muro más cercana a ella), con la bisagra en el extremo más cercano a una esquina. Si abre hacia una vecina que solo cubre una punta de la puerta (el muro sigue más allá de ella), la bisagra va en esa punta, para que la hoja abierta quede dentro de la vecina. Un clic la pone en la habitación dueña del muro (la que tiene el grosor; del otro lado abre "hacia afuera"), una sola vez, queda seleccionada y es una sola entrada de Deshacer. La herramienta sigue puesta para poner otra; Esc la suelta. Arrastrar mueve la vista.

Donde no cabe, el fantasma se ve rojo con el motivo en una línea y el clic no hace nada: se sale del muro, el muro es más corto, supera el alto de la habitación, o se monta sobre otra abertura del mismo muro, de cualquiera de los dos lados (en altura también: una ventana alta sobre una puerta sí cabe). Lo dice `openingProblem`; `openingAt` calcula el fantasma. Con palabras o por MCP, `addOpening` sigue sin rechazar montarse, como antes.

Una puerta seleccionada trae en el panel **Cambiar bisagra**, **Abrir al otro lado** y **Corrediza** (o **Batiente** si ya lo es). Son las mismas órdenes de arriba. Sus avisos `door-swing` salen en el mismo panel: al cambiar la bisagra se ve si se fueron.

Ver todo deja la casa por debajo de la barra de herramientas del plano, del precio y de Plano/3D: ningún muro queda tapado.

**Habitación.** Arrastrar dibuja un rectángulo (las caras de dentro de la habitación nueva) con su ancho y fondo en vivo, con imán cada 10 mm y a las caras exteriores de los muros que hay y a su prolongación, para alinear. Si un lado cae sobre la cara exterior de un muro de otra habitación, la nueva queda pegada: comparten ese muro como con `attachRoom` (su lado mide 0), con el desplazamiento que corresponda. Si cae sobre varias, queda pegada a todas: cada lado con la suya. Lo que no puede ser se ve rojo con el motivo y al soltar no se crea nada: menos de 500 x 500 por dentro, o montarse sobre otra habitación o sus muros. Al soltar se crea "Habitación N" con muros de 150 y el alto de la habitación a la que queda pegada (o 2400), queda seleccionada y la barra de órdenes sugiere "llámala …". Es una sola entrada de Deshacer.

Si el muro de la otra no cubre todo el lado (la nueva es más larga), ese tramo queda sin muro, como pasa con `attachRoom`, y la respuesta lo dice: "Ojo: 850 mm de su muro oeste quedan sin muro, porque el de la otra habitación no llega hasta allá."

En el motor: `previewRoom(world, rect)` dice qué saldría (con quién comparte, desplazamientos, tramos sin muro y el motivo si no se puede), `roomProblem` solo el motivo, y `drawRoom` la crea. `snapToFaces` es el imán. El MCP lo expone como `world_draw_room`.

Límites de las puertas y las herramientas:

- Una puerta que abre hacia afuera por un muro sin vecina abre al exterior, aunque haya otra habitación cerca detrás (por ejemplo a 50 mm): solo cuenta una vecina pegada.
- Una puerta de un muro compartido puede pasar más allá de la vecina (el muro de la dueña sigue). Ese trozo del vano da al muro de la vecina; no se avisa.
- Una corrediza no revisa si su hoja pasa sobre otra abertura del mismo muro; solo si tiene muro para correr.
- Si una habitación dibujada queda bajo dos habitaciones por el mismo lado, comparte muro con las dos, pero fuera del plano ese muro solo ve las puertas de la primera (ver los límites de "Plano 2D y mover muros").

## Recintos en L, T y U, muros interiores y trasladar

La habitación sigue siendo un rectángulo con cuatro muros. Lo que la vuelve una L, una T o una U son sus **recortes**: macizos a toda altura pegados al menos a un muro. Un **muro interior** es un macizo delgado a toda altura, marcado como muro (`kind: "wall"`). Así el piso, la cocina, los avisos, la cotización y Blender siguen igual, y una casa de antes se abre igual.

### Forma del recinto

`roomShape(room)` dice la forma mirando solo los recortes (las columnas sueltas, los muros bajos y los muros interiores no cuentan):

| Forma | Cuándo |
| --- | --- |
| rectangular | Sin recortes. |
| L | Un recorte en una esquina (toca dos muros contiguos). |
| U | Un recorte en un solo muro, sin tocar las esquinas. Una columna pegada a un muro, a toda altura, también es un recorte: la habitación queda en U. |
| T | Dos recortes, en las dos esquinas de un mismo muro, con piso entre los dos a lo largo de ese muro. Si se tocan, no es T: es "otra". |
| otra | Cualquier otra combinación con recortes. |

`roomOutline(room)` da el contorno libre como polígono: los vértices de la cara interior, en mm de la casa, en sentido horario visto con el norte arriba, sin vértices repetidos ni en medio de un lado. Lo cambian los macizos pegados a un muro (o a otro macizo que lo está), como el perímetro; una columna suelta es un hueco dentro. Su perímetro es el de `freePerimeter`. Si un muro interior de muro a muro parte la habitación, el contorno es el del pedazo mayor y `note` lo dice.

En el plano, el piso de una habitación con recortes se dibuja con ese contorno (la L se lee como una L; para el dibujo solo cuentan los macizos que llegan al techo, así que un muro bajo o un poyo pegado al muro no cambian el piso, como antes), los recortes y los muros interiores con el color de muro, y cada cara libre de un recorte lleva su cota por el lado del piso: las dos caras de la L. La etiqueta va en el pedazo más grande. `describePlan` y `world_plan` lo dicen solo si no es rectangular: "Sala: en L, 5,00 x 4,00 m por fuera del recorte, 17,00 m² libres…"; `describeWorld` agrega la línea "Forma: en L por Recorte (id: recorte); las medidas de arriba son por fuera del recorte." Una casa de antes con una "Esquina cerrada" ahora se describe en L.

### Crear recintos en L, T y U

Las medidas de un recorte son siempre ancho (de oeste a este) por fondo (de norte a sur), como las de todo macizo. En un muro este u oeste eso quiere decir: el primer número es lo que el recorte entra en la habitación y el segundo lo que ocupa a lo largo del muro. "recorte de 1 x 2 al centro del muro este" entra 1 m y ocupa 2 m del muro.

Sin nada seleccionado:

| Dices | Sale |
| --- | --- |
| "habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5" | Rectángulo de 5000 x 4000 con un recorte de 2000 x 1500 en la esquina noreste. |
| "sala en L de 5 x 4, recorte de 2 x 1,5 en la esquina noreste" | Igual, con nombre Sala. |
| "habitación en U de 5 x 4 con un recorte de 2 x 1 al centro del muro norte" | Recorte de 2000 de ancho por 1000 de fondo, centrado y pegado al muro norte. |
| "habitación en T de 6 x 4 sin las esquinas suroeste y sureste de 2 x 1,5" | Dos recortes de 2000 x 1500. |

También valen "sin esquina noreste de 2 x 1,5" y "con la esquina noreste recortada 2 x 1,5". Dónde va la habitación puede ir antes o después del recorte: "dormitorio en L de 4 x 4 sin la esquina noroeste de 1,5 x 1,5 al sur de la sala" queda pegado al sur de la Sala. Si falta la esquina, el muro o el tamaño del recorte, pregunta con un ejemplo. Si el recorte no cabe, no crea nada y dice por qué. Si lo pedido queda de otra forma ("en T" con una sola esquina), lo crea y lo dice. Con una orden va un recorte en un solo muro, o recortes de esquina del mismo tamaño; si la frase pide dos muros o dos tamaños, no crea nada y dice cómo hacerlo: crear la habitación con uno y agregar el otro con ella seleccionada.

Con la habitación seleccionada siguen las de siempre ("recorta la esquina noreste 2 x 1,5 m", "recorta 1 x 1 m a 0 del muro norte y 0 del muro oeste": si la frase da la distancia a los muros, va ahí) y además "recorte de 2 x 1 al centro del muro norte" y "recorte de 1,5 x 1 en el muro sur a 1 m de la izquierda" (la izquierda mirando el muro desde dentro). Un recorte a toda altura pegado a un muro, dicho de cualquiera de estas formas, tampoco puede tapar la puerta de la vecina ni partir la habitación.

### Herramienta Recorte (C)

Arrastrar dentro de una habitación dibuja un rectángulo, cada 10 mm, con imán a las caras interiores de los muros de esa habitación y a las caras de sus macizos (a 40 mm u 8 puntos de pantalla, lo que sea más). Se ven su ancho, su fondo, las distancias a los cuatro muros y la forma que queda ("queda en L"). Se ve rojo, con el motivo, si no toca ningún muro ("Un recorte va pegado a un muro. Para una columna suelta, dilo con palabras."), si pasa del 60 % de la habitación, se monta sobre otro macizo, tapa una puerta o ventana (también la de la vecina, del otro lado), se sale, o la parte en dos ("Ese recorte dejaría la habitación en dos pedazos: dibuja dos habitaciones."). Al soltar crea el macizo "Recorte", lo deja seleccionado y es una sola entrada de Deshacer. En el motor: `cutoutProblem` y `addCutout`; `cutoutDraft` calcula el fantasma.

### Editar macizos en el plano

Con Seleccionar y un macizo seleccionado (recorte, columna, muro bajo o muro interior):

- **Arrastrarlo lo mueve** cada 10 mm, con imán a las caras de los muros y de los otros macizos y cotas en vivo hasta los cuatro muros. Un recorte sigue pegado al muro que tocaba: solo corre a lo largo. Si no cabe donde se suelta, se queda en lo último que cupo y dice por qué. También se arrastra un macizo de la habitación seleccionada.
- **Sus tiradores** (los cuadritos en el medio de cada lado) lo estiran o lo achican, con el mismo imán y las mismas reglas, y al menos 50 mm por lado. Un lado pegado a un muro no tiene tirador. Un muro interior tiene tiradores solo en sus dos extremos y no baja de 300 mm de largo. Los tiradores miden lo mismo en pantalla con cualquier zoom.
- Las reglas son las de crearlo (`blockEditProblem`): no se sale, no pasa del 60 %, no se monta sobre otro macizo, no tapa una puerta o ventana, tampoco la de la vecina del otro lado del muro, y lo que llega al techo no parte la habitación en dos. Un muro interior estirado de muro a muro sí la parte: se estira igual y el aviso lo dice, como con la herramienta Muro.
- Lo último que cabe también cae cada 10 mm, salvo que quede justo pegado a una cara: no queda a 1 mm de un muro.
- Esc cancela; cada arrastre es una sola entrada de Deshacer. Las flechas siguen como antes (10 mm hacia el punto cardinal; con Mayús, 100).

### Muros interiores

**Herramienta Muro (M).** Arrastrar dentro de una habitación dibuja un tabique recto de 100 mm de grosor y a toda altura, horizontal o vertical según hacia dónde se arrastra más. Va centrado en el puntero, cada 10 mm, y cada extremo se pega a un muro o a un macizo si queda a 40 mm u 8 puntos o menos. Se ven su largo y sus distancias a los muros de los lados. Rojo, con el motivo, si mide menos de 300, se monta sobre otro macizo o tapa una puerta o una ventana. Si va de muro a muro y parte la habitación, se crea igual y lo dice: "Este muro parte Sala en dos. Si son dos cuartos, conviene dibujarlos como dos habitaciones para que cada uno tenga sus puertas y su piso."

**Con palabras**, con la habitación seleccionada. Solo "muro interior", "tabique" o "muro suelto" crean uno; "muro" a secas sigue siendo un muro de la habitación ("muro norte", "corre el muro").

| Dices | Sale |
| --- | --- |
| "muro interior de 2 m desde el muro norte a 1,5 m del muro oeste" | Vertical, de la cara norte hacia el sur, 2000 de largo, de x 1500 a 1600. |
| "tabique de 2,4 m a 1 m del muro sur desde el muro este" | Horizontal, de la cara este hacia el oeste, con su cara sur a 1000 del muro sur. |
| "muro interior de 10 cm de grosor y 2 m de largo desde…", "tabique de 2 m con 20 cm de grosor desde…" | Otro grosor. |
| "tabique de muro a muro a 2 m del muro oeste" | De la cara norte a la sur. |

La distancia es hasta la cara del muro interior más cercana a ese muro. "Desde la pared norte" vale igual que "desde el muro norte". Un muro interior va siempre hasta el techo: "de 2 m de alto" no es su largo, y si falta el largo lo pregunta. Con él seleccionado: "muévelo 20 cm al este", "largo 2,5 m" (crece desde el extremo que no toca un muro), "grosor 15 cm" (desde su cara oeste o norte), "quítalo". Se dibuja como muro en el plano y en 3D, estorba como cualquier macizo y el piso descuenta su área. En el motor: `innerWallProblem`, `addInnerWall` e `innerWallDraft`.

### Trasladar una habitación

`moveRoom(world, roomId, dx, dz, { withNeighbors })` mueve el origen: muebles, aberturas, macizos, puntos, luces y piso van con ella porque se miden desde su esquina. Es todo o nada. No se puede si:

- su huella con sus muros se monta sobre la de otra habitación (la misma regla de dibujar);
- **deja de apoyarse en su vecina**: comparte un muro de grosor 0 que se apoya en la vecina, o la vecina se apoya en ella. A lo largo de ese muro sí se corre, mientras el muro de grosor 0 siga cubierto entero (la regla de correr muros) y las puertas compartidas sigan dando enteras a la otra. El mensaje dice hasta dónde: "Baño comparte su muro oeste con Sala. Para moverla sola, tiene que seguir pegada: puedes correrla a lo largo de ese muro hasta 500 mm al sur o 150 mm al norte, o di "muévela con sus vecinas"."
- una puerta, ventana o paso de un muro compartido deja de dar entera a la otra habitación, o pasa a dar a ella (así siempre se puede volver).

Lo que ya estaba mal antes (dos habitaciones montadas de una casa vieja, un muro de grosor 0 a medio cubrir) no impide moverla mientras no empeore; pero si un traslado lo arregla, volver atrás ya no se puede con otro traslado (sí con Deshacer). Dos habitaciones que quedan muro con muro, cada una con el suyo, se pueden volver a separar: eso no es compartir muro.

Con la habitación seleccionada: "mueve la habitación 1 m al este", "muévela 50 cm al sur", "muévela con sus vecinas 2 m al norte" (todo el grupo unido por muros compartidos) y "mueve toda la casa 1 m al oeste" (también sin nada seleccionado). Sin hacia dónde ("muévela 50 cm"), lo pregunta con un ejemplo. "Mueve la cocina 1 m al norte" sigue pasando a tu IA, aunque la habitación se llame Cocina: puede ser la cocina de muebles. "Muévela" con un mueble, un macizo, una abertura o un punto seleccionado sigue moviendo esa cosa.

En el plano, con Seleccionar y la habitación seleccionada, arrastrar dentro de su piso la mueve cada 10 mm (también lo más que cabe: cada 10 mm, o justo cara con cara con otra habitación), con imán a las caras exteriores de las otras habitaciones; se ve dónde estaba, a trazos, y cuánto se movió. Si no cabe, se queda en lo más que cabe y dice por qué: una habitación pegada, arrastrada en diagonal, se queda corriendo a lo largo de su muro. Arrastrar sobre un macizo mueve el macizo; sobre un mueble o en vacío, la vista. Flechas: 10 mm, con Mayús 100. Un arrastre es una sola entrada de Deshacer. El MCP lo expone como `world_move_room`; `roomMoveLimit` da lo más cercano que cabe y `snapRoomMove` el imán.

Límites de esta parte:

- No hay puertas ni ventanas en muros interiores ni en las caras de un recorte.
- Una habitación no se despega de su vecina ni se juntan dos habitaciones: para separarlas, muévelas con sus vecinas o redibuja una.
- Un recorte no revisa los muebles que ya están donde cae, como cualquier macizo: `world_check` avisa (`hits-block`).
- Arrastrar un mueble en el plano todavía no lo mueve: se mueve en 3D, con flechas o con palabras.
- Con las flechas o con palabras ("muévelo 50 cm al sur"), un recorte sigue las reglas de siempre de un macizo: todavía no revisa la puerta de la vecina del otro lado del muro. En el plano, arrastrándolo, sí. Un muro interior la revisa siempre.
