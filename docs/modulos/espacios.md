# Sección: Espacios

> Hecho hasta ahora: habitaciones rectangulares con grosor por muro, puertas, ventanas y pasos; habitaciones contiguas que comparten muro (`attachRoom`, `adjacentWall`, `effectiveOpenings`); macizos (habitación en L, columnas, buitrones, muros bajos); pisos; electricidad, agua y gas; sol; cotas y arrastre en el visor; **plano 2D** con recintos (área libre y perímetro), descarga en SVG y **mover muros** sin mover lo de la casa (ver abajo). Pendiente: dibujar habitaciones y muros en el plano, puertas y ventanas con clic, lado y sentido de apertura de las puertas, recintos no rectangulares, niveles e importación de escaneos.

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

Límites: los macizos son rectangulares y alineados con los muros. No hay muros inclinados ni curvos. Las caras de una esquina cerrada no admiten todavía puertas ni ventanas, y un mueble contra una de esas caras se coloca como mueble suelto, con su separación del muro.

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
- **Puertas**: el hueco de lado a lado del muro, la hoja abierta a 90° y su barrido. Abre hacia dentro de la habitación que la guarda, con la bisagra en su extremo izquierdo visto desde dentro. **Ventanas**: el hueco con tres líneas finas. **Pasos**: el hueco con sus dos bordes.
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

Con palabras, con el muro seleccionado: "corre el muro 30 cm hacia afuera", "agranda 30 cm", "empuja el muro 30 cm", "sácalo 30 cm", "corre el muro 20 cm hacia adentro", "achica 20 cm", "mete el muro 20 cm", "corre la pared 30 cm hacia afuera", "corre el muro 10 mm al este" y "que la habitación mida 4 m de ancho" (desde el muro este u oeste; el fondo, desde el norte o el sur). La medida solo cambia cuando la frase habla de la habitación: sin sujeto, con "la habitación", "el cuarto", "la pieza" o su nombre. "Que la puerta mida 90 cm de ancho" o "que el armario tenga 50 cm de fondo" siguen siendo de la puerta o del mueble, y "que la cocina tenga 60 cm de fondo" pide la cocina de muebles aunque la habitación se llame Cocina. "De largo" no corre nada: el largo de un muro cambia corriendo los muros de sus extremos, y la respuesta dice cuáles. "Agranda el cuarto 50 cm" corre el muro seleccionado, pero "mueve el cuarto 1 m al norte" no: trasladar una habitación entera aún no se puede. Con la habitación seleccionada, "llámala Estudio", "nombre Cocina" o "renómbrala Baño social" le cambian el nombre. "plano", "vista de planta" y "vista 2d" llevan al plano; "vista 3d", a la vista 3D.

### Qué hace correr un muro (`moveWall`)

- Corre la **cara interior** del muro: positivo hacia afuera (la habitación crece), negativo hacia adentro.
- **Nada de la casa se mueve**, salvo lo que va en ese muro: sus puertas y ventanas, sus puntos y los muebles pegados a él. Si el muro corrido es el norte o el oeste, cambia el origen de la habitación y se ajustan las medidas que se toman desde ese lado (la distancia desde la izquierda en el muro de al lado, la `x` o la `z` de macizos y luces), para que todo quede en su sitio. Un mueble suelto con separación de ese muro se queda donde está y su separación cambia lo que se corrió.
- **Muro compartido**: se corre para las dos habitaciones; la vecina se achica o se agranda lo mismo y siguen compartiéndolo. La puerta entre las dos se va con el muro. Da lo mismo correrlo desde una que desde la otra.
- **Si algo deja de caber, no cambia nada** y dice por qué y hasta dónde sí se puede, en una frase: "Así el muro este quedaría cruzando Armario: muévelo antes o corre el muro hasta 400 mm hacia adentro." Cuenta como no caber: un mueble, una abertura, un macizo, un punto o una luz que el muro cruzaría; un mueble pegado que quedaría más hondo que el cuarto; una habitación (o la vecina) por debajo de 500 mm; montarse sobre otra habitación; muebles que quedarían encimados, metidos en un macizo o tapando una puerta; dos habitaciones que quedarían pegadas sin ser vecinas (su muro pasaría a ser uno y correrlo de vuelta movería a las dos); y dejar sin muro un tramo de un muro de grosor 0, el que pone la vecina. Lo que ya estaba mal antes no impide correrlo.
- El piso se recalcula solo con las medidas nuevas. De ida y de vuelta, el mundo queda igual.

Límites de esta parte:

- Las puertas abren hacia dentro de la habitación que las guarda, con la bisagra a la izquierda vista desde dentro: el modelo todavía no guarda el lado ni el sentido.
- No se traslada una habitación entera: solo se corren sus muros.
- En la sección Objetos el teclado no cambia la casa (Deshacer sí funciona).
- Un muro que da a dos habitaciones no se corre todavía ("No se puede correr: el muro este de Cocina da a 2 habitaciones (Baño y Ropas)"), ni desde un lado ni desde el otro. En el plano sí lleva los huecos de las puertas de las dos, y cada una cuenta para la habitación.
- Un muro de grosor 0 que la vecina no cubre entero queda abierto en el plano, igual que en 3D.
- Si dos habitaciones tienen cada una su propio muro en el lado que comparten, cada una dibuja su mitad.
- No se dibujan habitaciones ni muros nuevos en el plano, ni se ponen puertas con un clic: se piden con palabras. Los recintos son los rectángulos de las habitaciones.

