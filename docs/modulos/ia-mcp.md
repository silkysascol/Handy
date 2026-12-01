# Módulo: IA y MCP

## Objetivo

Que cualquier IA (Claude Desktop, Claude Code, Cursor, agentes locales con Ollama/LM Studio) pueda diseñar, cotizar y modificar proyectos de Handy con herramientas tipadas y explicables.

## Hoy

`apps/mcp-server` expone por stdio:

| Herramienta | Entrada | Salida |
| --- | --- | --- |
| `design_cabinet` | medidas, repisas, puertas, zócalo, unión, espesor, obstáculos opcionales | modelo con posiciones 3D, avisos, colisiones, lista de corte, cotización |
| `cutlist` | igual | lista de corte |
| `search_prices` | categoría, texto, espesor, acabado | ofertas de los proveedores configurados |
| `check_collisions` | gabinete + obstáculos (cajas con nombre) | choques al abrir puertas y cajones, con ángulo o recorrido |

Variable `HANDY_CATALOG` para apuntar a un catálogo propio. Los precios propios del usuario viven en `precios.json` junto al mundo, o donde indique `HANDY_PRICES`.

Flujo de precios reales: `prices_needed` → la IA busca cada renglón en las tiendas del usuario con sus propias herramientas de búsqueda → `price_set` con tienda y enlace → `world_quote`. La IA solo anota precios que vio en la página de la tienda o que el usuario le dio; nunca estimados.

### Herramientas del mundo

El mundo vive en `~/.handy/mundo.world.json` o donde indique `HANDY_WORLD`. La IA debe llamar a `world_describe` antes de proponer algo. Para un mueble suelto (mesa, isla), `world_place_cabinet` y `world_place_frame` aceptan `gap`, la separación del muro; `world_update_item` acepta `gap` y `rotate` (cuartos de vuelta sin moverlo de sitio). `world_check` avisa de pasillos angostos y de puertas con poco espacio al frente.

| Herramienta | Qué hace |
| --- | --- |
| `world_create` | Crea el mundo. No sobrescribe uno existente sin `overwrite: true`. |
| `world_describe` | Estado completo en texto: habitaciones, muros, aberturas, muebles y tramos libres. |
| `world_add_room` | Habitación rectangular, suelta o pegada a otra con `attachTo` y `side` (comparten muro). |
| `world_add_opening` | Puerta, ventana o paso en un muro. Una puerta acepta `hinge` (`left` o `right`, mirando desde dentro de esa habitación) y `swing` (`in` hacia ella, `out` hacia la vecina o el exterior, `slide` corrediza). |
| `world_update_opening` | Cambia una abertura existente: posición, medidas, antepecho y, en puertas, `hinge` y `swing`. Se cambia desde la habitación que la guarda. Responde cómo quedó la puerta y los avisos `door-swing` que queden. |
| `world_draw_room` | Habitación por sus caras interiores en el plano de la casa (`x0`, `z0`, `x1`, `z1`), como al dibujarla en el visor: queda pegada a las que toque por fuera y comparte esos muros. Rechaza menos de 500 x 500 o montarse; con `check: true` solo dice qué saldría. |
| `world_free_runs` | Tramos de muro donde cabe un mueble de cierta altura. |
| `world_place_cabinet` | Coloca un gabinete contra un muro y devuelve los avisos que provoca. Con una sola puerta, `hingeSide` dice de qué lado van las bisagras (`left` por defecto). |
| `world_place_frame` | Coloca una mesa o estantería de tubo cuadrado; devuelve barras de 6 m, peso y avisos. |
| `world_update_item` | Cambia medidas, posición o partes de un mueble; valida que quepa. Si un calado del mesón ya no cabe con las medidas nuevas, lo quita y la respuesta lo dice. |
| `world_command` | Aplica una orden corta en español sobre una selección, igual que la barra del visor. |
| `world_remove_item` | Quita un mueble. |
| `world_check` | Revisa todo: solapes, aberturas tapadas, colisiones al abrir, lo que queda donde abre la hoja de una puerta de la casa (`door-swing`, con `doors`: la puerta o las dos puertas de las que habla), reglas constructivas. |
| `world_quote` | Cotización de todo el mundo: muebles (tableros según plano de corte) y pisos. |
| `world_cutplan` | Acomoda las piezas en tableros y escribe el despiece imprimible y el CSV. |
| `world_assembly` | Pasos de armado de un mueble en tres niveles (`guided`, `normal`, `expert`), con acciones, medidas de cada herraje y comprobaciones; escribe el manual imprimible. |
| `world_drilling` | Plano de perforación por pieza: herraje, diámetro, profundidad, cara o canto y distancias a los bordes. |
| `world_add_block`, `world_remove_block` | Columna, buitrón, muro bajo o esquina cerrada (habitación en L) dentro de una habitación. Para moverlos o cambiarlos: `world_command` con `roomId` y `blockId`. |
| `world_add_cutout` | Recorte que cambia la forma del recinto: un macizo a toda altura pegado al menos a un muro (`x`, `z`, `width`, `depth` en mm desde la esquina interior noroeste). En una esquina deja la habitación en L; en un solo muro, en U; en las dos esquinas de un mismo muro, en T. Rechaza si no toca un muro, se sale, pasa del 60 %, se cruza con otro macizo, tapa una puerta o ventana (también la de la vecina) o parte la habitación en dos. Para una columna suelta, el motivo te dice que uses `world_add_block`. Con `check: true` solo dice si cabe. Devuelve la forma y el contorno. |
| `world_add_inner_wall` | Muro interior suelto (tabique): `x`, `z` de su esquina noroeste, `length`, `along` (`z` de norte a sur, `x` de oeste a este) y `thickness` (100 por defecto). Rechaza si mide menos de 300, se sale, se monta sobre otro macizo o tapa una abertura. Si parte la habitación en dos, lo crea y lo avisa. Para moverlo, alargarlo o engrosarlo: `world_command` con `roomId` y `blockId` ("muévelo 20 cm al este", "largo 2,5 m", "grosor 15 cm"). |
| `world_move_room` | Traslada una habitación entera `dx` mm al este y `dz` mm al sur (negativos, al oeste y al norte) con todo lo de dentro. Con `withNeighbors` mueve el grupo unido por muros compartidos. Si se montaría, si dejaría de apoyarse en la vecina o si una puerta compartida dejaría de dar a la otra, no cambia nada y dice hasta dónde sí se puede (y, si está pegada, que uses `withNeighbors: true`); a lo largo del muro compartido sí se corre. Con `dx` y `dz` en 0 responde que no se movió. |
| `world_add_point` | Toma, interruptor o punto de datos en un muro, o luz en el techo, a la altura habitual de su tipo. Para mover o quitar: `world_command` con `roomId` y `pointId`. |
| `world_electrical` | Puntos de una habitación, franjas donde no perforar, estimado de cajas, tubería y cable, y avisos. Con `spread: true` reparte tomas. |
| `world_add_fixture` | Puntos de agua, desagüe y gas de un aparato (lavaplatos, lavamanos, lavadora, lavadero, sanitario, ducha, calentador, estufa) a sus alturas habituales. Los puntos sueltos van con `world_add_point` (`water`, `drain`, `gas`). |
| `world_kitchen` | Propone una cocina por módulos sobre un muro, o en L sobre dos con `corner`, y, con `apply: true`, la coloca. Usa los puntos de lavaplatos y gas que ya estén en ese muro. Con `appliances` les reserva sitio a nevera, lavavajillas, horno y estufa de piso, y los coloca como volúmenes de referencia. Sin punto de gas en la fila, el horno va con la estufa eléctrica encima. Con `tower: true` en el horno, va en una torre junto a la nevera. Si el lavavajillas no tiene sitio para un mueble al otro lado porque ahí termina la fila, va en la punta con un costado de remate: un tablero de 18 mm con `role: "panel"` que la cierra y sostiene el mesón. Lo que no cabe vuelve en `plan.skipped` con su motivo. Con `outlets: true` pone también sus tomas: las de los aparatos nuevos y las del mesón. Si lleva altos, pone un mueble puente sobre cada nevera, salvo con `bridge: false`. Con `corner` la cocina va en L, con un esquinero en la esquina. Con `island` pone además una isla frente a la fila. El mesón lleva sus calados; con `cutouts` se piden otras medidas y con `countertop` se hace postformado, de granito o de cuarzo, por metro. Detalle abajo. |
| `world_place_appliance` | Nevera, estufa, lavadora, lavavajillas, horno, microondas o secadora como volumen de referencia, con sus avisos de conexiones y espacio al frente. |
| `world_set_site` | Ciudad o coordenadas de la casa y hacia dónde mira de verdad el muro norte del modelo. |
| `world_sun` | Por ventana: horas de sol directo, horario, alcance y muebles asoleados, en una fecha o en solsticios y equinoccio. |
| `prices_needed` | Renglones del presupuesto con su clave y el precio que tienen hoy: falta, viejo o al día. Es la lista de compras que la IA debe ir a buscar. |
| `price_set` | Anota un precio visto en una tienda (nombre, tienda, valor, presentación, enlace, fecha) para la clave de un renglón. |
| `price_list`, `price_remove` | Ver y borrar precios anotados. |
| `world_floor_plan` | Cálculo del piso de una habitación: piezas, cajas, pega, boquilla, avisos. |
| `world_plan` | El plano en texto: cada habitación con su forma si no es rectangular ("en L, 5,00 x 4,00 m por fuera del recorte"), sus medidas por dentro, m² libres, perímetro, puertas, ventanas y pasos, y con quién comparte cada muro; al final el total de m² libres. Con `svg: true` trae además el plano dibujado en SVG (muros, puertas con su barrido, muebles, puntos, cotas, escala y norte), el mismo que baja el visor; `items: false` lo deja sin muebles. |
| `world_move_wall` | Corre un muro: `roomId`, `wall` y `delta` en mm (positivo hacia afuera). Nada de la casa se mueve salvo lo que va en ese muro; si es compartido, la vecina se achica o se agranda lo mismo. Si algo deja de caber, choca, se monta o queda un tramo sin muro, no cambia nada y dice hasta dónde sí se puede. Con palabras: `world_command` con el muro y "corre el muro 30 cm hacia afuera". |
| `world_export_gltf` | Escribe el `.gltf` para Blender. |

### Cocina con electrodomésticos (`world_kitchen`)

`appliances` es una lista de hasta 4 aparatos. La cocina usa uno de cada tipo: el primero de la lista.

| Campo | Valores | Para qué |
| --- | --- | --- |
| `type` | `fridge`, `dishwasher`, `oven`, `range` | Nevera, lavavajillas, horno o estufa de piso |
| `width` | mm, opcional | Ancho real del aparato: nevera 500 a 1000, lavavajillas 450 a 600, estufa de piso 500 a 900. El horno no lo usa |
| `side` | `left`, `right`, opcional | Solo nevera: en qué punta de la cocina va. Por defecto la escoge Handy |
| `height` | mm, opcional | Solo nevera: su alto real, de 1400 a 2100. Por defecto 1750. De él sale la altura del mueble puente. En los demás aparatos no se usa |
| `tower` | `true` o `false`, opcional | Solo horno: `true` lo pone en una torre, a la altura de la vista, junto a la nevera. Sin él, o con `false`, va bajo el mesón como siempre. En los demás aparatos no se usa |

Ejemplo: `{ "roomId": "cocina", "wall": "north", "appliances": [{ "type": "fridge", "side": "left", "height": 1850 }, { "type": "dishwasher", "width": 450 }] }`. Sin `apply` solo propone; con `apply: true` coloca.

`outlets` es `true` o `false`. Por defecto, `false`: la cocina no crea ninguna toma. Con `true` propone, y con `apply: true` coloca, una toma detrás de cada aparato nuevo que la pide y las del mesón, todas con protección GFCI. Los muebles y los aparatos salen iguales con `outlets` que sin él.

`bridge` es `true` o `false`. Por defecto, `true`: si la cocina lleva altos, sobre cada nevera de la fila va un mueble puente, "Puente nevera". Va sobre la que coloca la cocina, a todo el ancho de su hueco, y sobre las que ya estaban en el muro, dentro de la fila o pegadas a una punta, al ancho de ellas. Deja 50 mm de aire sobre la nevera y llega hasta la tapa de los altos, a 2200 mm del piso. Con `false` no sale. Lo demás de la cocina es igual con `bridge` que sin él. Sin altos (`uppers: false`, o un cuarto de menos de 2200 mm de alto) no hay puente.

Qué vuelve en `plan`:

| Campo | Qué trae |
| --- | --- |
| `plan.modules` | Los muebles, como siempre. El del horno se llama "Bajo horno", con `role: "oven"`. El mueble puente se llama "Puente nevera": va entre los altos, de izquierda a derecha, con `role: "upper"` y sin número. Las cajas del horno de torre son "Torre · bajo", "Torre · horno" y "Torre · alto", con `role: "tower"`: no son bajos ni altos. El costado de remate es "Costado de remate", con `role: "panel"`: 18 de ancho, 900 de alto y 618 de fondo, con `params.panelOnly: true`; es un solo tablero, no un bajo |
| `plan.appliances` | Los aparatos de la fila, de izquierda a derecha: los nuevos y los que ya estaban en el muro. Los que ya estaban llevan `existingId` y no se colocan otra vez |
| `plan.skipped` | Lo que se pidió y no se colocó: `{ type, reason }`. El motivo viene en español, listo para repetirlo tal cual |
| `plan.points` | Las tomas nuevas: `{ name, offset, height, for }`. `for` es el nombre del aparato al que sirve; las del mesón no lo llevan. Sin `outlets` viene vacío |
| `plan.notes` | Las notas de siempre, más las de los aparatos, las del puente y las de las tomas. Trae "Falta por conectar: …" si a un aparato nuevo le falta una conexión, contando las tomas del plan |

Con `apply: true`, `itemIds` trae primero los muebles y después los aparatos nuevos, y `pointIds` trae los ids de las tomas creadas, en el orden de `plan.points`. Sin `outlets`, `pointIds` viene vacío.

- Un ancho fuera de rango devuelve un error y no coloca nada: "Nevera: el ancho va de 500 a 1000 mm; pediste 450." Con el alto de la nevera pasa igual: "Nevera: el alto va de 1400 a 2100 mm; pediste 2500."
- Un puente que no cabe no es un error: la cocina sale sin él y una nota dice por qué. Pasa si sobre la nevera quedan menos de 300 mm, si en esa franja del muro hay una ventana, una puerta, una columna u otro mueble, o si taparía un punto del muro. Por ejemplo: "Puente nevera: sin poner. La nevera llega a 1900 mm del piso y encima no quedan los 300 mm que pide el mueble."
- Si el puente es el único alto que cupo, una nota más lo dice: "Puente nevera: es el único alto. En el resto del muro no cupieron otros."
- La nota del puente le dice al usuario que mida su nevera antes de cortar. Si el usuario da el alto, aquí es repetir la llamada con `height` en la nevera; si no quiere el mueble, con `bridge: false`.
- Un aparato que no cabe no es un error: la cocina sale sin él y queda en `plan.skipped`.
- Horno sin punto de gas: no hay parámetro nuevo. Si se pide `oven` y en la fila no hay punto de gas, ni estufa de piso, "Bajo horno" es la zona de cocción: va en un tramo libre, a 300 mm o más del módulo del lavaplatos y de cualquier nevera, sin nada del cuarto a menos de 800 mm de su puerta, y la estufa eléctrica o de inducción va encima. Si hay otro sitio, no queda delante de un punto de agua o desagüe; si no lo hay, queda delante y una nota lo dice. Con una estufa de piso pedida el horno sobra, aunque ella ya estuviera en el muro lejos de la fila. Sobre él no va alto ni toma de mesón, y `plan.notes` trae "Bajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción…". Si no cabe, queda en `plan.skipped`: "Horno: sin colocar. Pide 600 mm, a 300 o más del lavaplatos y de la nevera. Hay 125 mm libres a la izquierda del lavaplatos y 725 a la derecha." Si cabe pero en todos los sitios algo queda frente a su puerta, el motivo lo nombra: "Horno: sin colocar. Donde cabe, Alacena quedaría a menos de 800 mm de su frente y la puerta no abriría."
- Horno de torre: `{ type: "oven", tower: true }`. Tres cajas de 600 x 600 apiladas: de 0 a 720 con zócalo y puertas, de 720 a 1380 abierta con el horno a 738 mm del piso, y de 1380 a 2200 con puertas si la cocina lleva altos y caben. Va junto a la nevera nueva, del lado de la fila; sin ella, en la punta más lejana del lavaplatos, y sin lavaplatos a la derecha. Si esa punta no sirve prueba la otra, y una nota lo dice. La punta debe estar libre a toda la altura de la torre, sin puntos de agua, desagüe o gas detrás, sin tapar tomas ni interruptores, y sin dejar sin sitio al módulo del lavaplatos ni al de la estufa. Sobre ella no van mesón ni alto. Si no cabe en ninguna punta, queda en `plan.skipped`: "Horno de torre: sin colocar. En las dos puntas, …", con la pista de pedir el horno bajo; no pasa a horno bajo por su cuenta. Con `outlets: true` su toma va detrás del horno, a 1000 mm del piso. Sin punto de gas, una nota dice que la estufa eléctrica va sobre cualquier bajo de 600 o más; si la fila no dejó ninguno, dice cómo darle sitio. Junto a la torre, el alto vecino lleva una sola puerta, y el puente de la nevera también si mide 600 o menos.
- Si la estufa del usuario es de gas, el punto va primero: `world_add_fixture` con `estufa`, o `world_add_point` con `gas`, y después la cocina. Con punto de gas en la fila el horno va junto al módulo de la estufa, como siempre.
- La cocina no crea puntos de agua ni de gas: para eso está `world_add_fixture`, y conviene poner los puntos de lavaplatos y de gas antes de pedir la cocina.
- Sin `outlets`, si a un aparato nuevo le falta una toma, la nota que sigue a "Falta por conectar" le dice al usuario que deshaga y pida la cocina otra vez con "y tomas". Para la IA eso es repetir la llamada con `outlets: true`: en una propuesta sin `apply` no hay nada que deshacer.
- Una toma nueva no cae encima de otro punto del muro ni detrás de un mueble colgado que ya estaba: se corre a un lado y una nota lo dice, o ese tramo se salta.
- Una toma que no se puede poner no es un error: se omite, y una nota dice cuál y por qué. Si algo falla al colocar, no quedan muebles, aparatos ni tomas.
- Las tomas solo salen al armar la cocina. Para una cocina ya armada, o para interruptores, luces y la toma de la campana, está `world_add_point`.
- Lavadora, secadora y microondas van aparte, con `world_place_appliance`.

### Cocina en L (`world_kitchen` con `corner`)

`corner` es `{ side?, length? }`. Sin él, la cocina va en línea, como siempre.

| Campo | Valores | Para qué |
| --- | --- | --- |
| `side` | `left`, `right`, opcional | La esquina, mirando el muro desde dentro. Por defecto, la del muro vecino con más tramo libre desde ella; en empate, la derecha |
| `length` | mm, opcional, desde 950 | Largo del brazo del muro vecino, contando la esquina. Por defecto, su tramo libre desde ella, hasta 4000 |

`length` de siempre es el largo del brazo del muro elegido, también contando la esquina: al menos 1000. `from` solo vale con la esquina a la derecha: el brazo va de ahí hasta ella.

Ejemplo: `{ "roomId": "cocina", "wall": "north", "corner": { "side": "right", "length": 2000 }, "length": 3000, "appliances": [{ "type": "fridge" }] }`.

- `plan` es el brazo del muro elegido, con el formato de siempre. Lleva el "Bajo esquinero" (`role: "base"`, 1000 de ancho, hasta la esquina) y, si cabe, el "Alto esquinero" (`role: "upper"`, 700). Los dos traen `params.blind: { side, width }`: el lado ciego y cuánto mide (650 abajo, 400 arriba).
- `plan.turn` es el brazo del muro de giro, con el mismo formato: sus bajos arrancan a 650 de la esquina y sus altos a 400. Su primer mesón trae `countertop.lead` si arranca antes de su módulo, hasta el canto del otro mesón.
- `plan.corner` es `{ side, wall, notes }`: la esquina, el muro de giro y las notas de la esquina (el esquinero, la regleta y la unión del mesón).
- Con `apply: true`, `itemIds` trae los de los dos brazos, primero los del muro elegido, y `arms` los trae por muro: `[{ wall, itemIds, pointIds }]`.
- Cada aparato va al primer brazo donde cabe: el del muro elegido y luego el otro. El horno sin torre y la estufa de piso van primero al brazo del punto de gas. La nevera y la torre van en una punta libre, nunca en la esquina. Lo que no cabe en ninguno queda en `skipped` del brazo donde se probó primero.
- Si en la esquina hay una puerta, una columna, un mueble o un punto de agua o gas (el de gas, a cualquier altura), si la esquina le quita el sitio al módulo del lavaplatos o de la estufa de un punto, o si el muro vecino no da para un módulo de 300 después de los 650, es un error: no coloca nada, dice qué estorba y en qué muro, y que la cocina en línea sigue disponible. Para la IA eso es repetir la llamada sin `corner`, o con el otro `side`.

### Isla (`world_kitchen` con `island`)

`island` es `true`, o `{ width?, aisle? }`. Sin él, la cocina va sin isla, como siempre.

| Campo | Valores | Para qué |
| --- | --- | --- |
| `width` | mm, de 900 a 3000, opcional | Ancho de la isla. Por defecto, el de la fila de bajos del muro elegido sin nevera ni torre, hasta 2400, en módulos iguales |
| `aisle` | mm, de 900 a 1500, opcional | Pasillo entre el frente del mesón de la fila y el del mesón de la isla. Por defecto 1000; si no cabe, baja hasta 900 |

Ejemplo: `{ "roomId": "cocina", "wall": "north", "appliances": [{ "type": "fridge" }], "island": { "width": 1800 } }`.

- La isla es de guardado: bajos de cocina en fila, sueltos en el cuarto, con un mesón propio de punta a punta. Mira hacia la fila: sus muebles se apoyan, de espaldas, en el muro de enfrente, con `gap`. En la L va frente al brazo del muro elegido.
- `plan.island` es `{ wall, gap, from, width, aisle, passage, modules, notes }`: el muro de enfrente, la separación de su espalda a él, dónde arranca y cuánto mide medida en el muro elegido, el pasillo, el paso que queda detrás, sus muebles y sus notas. Sus módulos llevan `role: "island"` y su `offset` se mide en el muro de enfrente, como el de cualquier mueble apoyado en él. No están en `plan.modules` ni cuentan como bajos de la fila.
- La fila sale igual con `island` que sin él: la isla no mueve nada.
- Con `apply: true`, `itemIds` los trae todos, con los de la isla al final, e `islandIds` solo los de la isla.
- Si no cabe no es un error: la cocina sale igual, sin ella, y `plan.skipped` trae `{ type: "island", reason }` con cuánto pide y cuánto hay. Un `width` o un `aisle` fuera de rango sí es un error, y no coloca nada.

### Mesón y calados (`world_kitchen` con `countertop` y `cutouts`)

El mesón lleva siempre dibujados sus calados: el del lavaplatos sobre su módulo y el de la estufa de empotrar sobre el suyo, o sobre el mueble del horno cuando es la zona de cocción. Con estufa de piso no hay. La isla no lleva.

| Campo | Valores | Para qué |
| --- | --- | --- |
| `countertop.material` | `"melamine"`, `"postformado"`, `"granito"`, `"cuarzo"` | De qué es el mesón, también el de la L y el de la isla. Por defecto, del mismo tablero |
| `cutouts.sink` | `{ width, depth }`, mm: ancho de 300 a 1000, fondo de 300 a 550 | Calado del lavaplatos. Por defecto 760 x 440 |
| `cutouts.cooktop` | `{ width, depth }`, mm: ancho de 400 a 900, fondo de 400 a 550 | Calado de la estufa de empotrar. Por defecto 560 x 490 |

Ejemplo: `{ "roomId": "cocina", "wall": "north", "countertop": { "material": "granito" }, "cutouts": { "sink": { "width": 700, "depth": 450 } } }`.

- Cada calado va centrado en su módulo, a 50 mm del frente del mesón, a 50 o más del fondo, de las puntas y de una unión, y entre los costados del módulo. Queda en `countertop.cutouts` del que lleva el mesón: `{ kind, x, y, width, depth }`, con `x` desde su costado izquierdo e `y` desde el frente. En las piezas (`Panel.cutouts`), `x` se mide desde la punta izquierda de cada pieza y llevan `radius: 10`.
- Junto a una punta, el de costumbre se angosta y una nota lo dice. El pedido no se angosta: si no cabe, es un error con sus números y no se coloca nada. Un tamaño fuera de rango también.
- Con otro material, `countertop.material` va en el que lleva el mesón y `underCountertop: { material }` en los que van debajo. El cuerpo de los bajos baja lo que mide (20 en piedra, 28 en postformado) y el alto sigue en 900. Ningún mueble ni aparato cambia de sitio.
- Si un tramo pasa de la pieza más larga (3050 en postformado, 3000 en piedra), `countertop.joints` dice dónde van las uniones, desde el costado izquierdo del que lo lleva: sobre un costado y lejos de los calados.
- La propuesta lo dice en una frase ("Mesón de granito 20 mm: 4000 mm en total, en 2 piezas…") y una nota por calado, con su medida y su sitio.
- `world_quote` trae la línea por metro ("Mesón de granito 20 mm: 4 m x 120 = 480") y la silicona de cada calado de lavaplatos. `world_cutplan` dice los metros y las piezas del mesón por metro, aparte de los tableros, y cada calado con su pieza ("Calados: Bajo 1 · Mesón corrido: Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda"); su resultado trae `countertops` y `cutouts`.
- Con el material escrito ("mesón de granito") sobre un mueble que ya tiene cubierta, `world_command` lo cambia en todos los muebles que comparten ese mesón.

Las reglas de dónde va cada aparato están en [muebles.md](muebles.md), "Cocina con electrodomésticos", las del puente en "Mueble puente sobre la nevera", las de las tomas en "Tomas de la cocina", las de la L en "Cocina en L", las de la isla en "Isla" y las del mesón en "Calados del mesón" y "Mesón por metro".

## Previsto

- `create_project`, `open_project`, `save_project`: trabajar sobre `.handy.json`.
- `add_furniture`, `modify_furniture` (comandos tipo "ensancha 100 mm"), `place_in_space`.
- `draw_space` (muros con grosor, aberturas), `import_space` (RoomPlan/glTF), `sun_study`, `electrical_points`, `infer_wiring`, `plumbing_route`.
- `search_hardware`: herrajes compatibles con una pieza (medida, carga, tipo) en las tiendas configuradas, con la ficha de movimiento.
- `set_motion`: fija el herraje y el movimiento de una pieza; `simulate_motion` anima y devuelve colisiones.
- `place_appliance`: reemplaza un módulo por un electrodoméstico (modelo o sugerido) y recalcula hueco, servicios y precio.
- `services`: alturas de desagüe, agua, gas y tomas para un módulo según reglas del país.
- `route_cable`: recorrido de cable para iluminación integrada.
- `set_hidden_fasteners`: activa el ensamble sin tornillos a la vista.
- `analyze_structure`: flecha, tensión y pandeo con cargas típicas.
- `export` a glTF/OBJ/STL/3MF/DXF/PDF.
- `suggest_improvements`: devuelve propuestas estéticas y constructivas con justificación.
- `generate_part`: pieza imprimible a medida, STL/3MF.
- Recursos MCP: catálogos, normativas por país, proyecto actual.
- Transporte HTTP (Streamable HTTP) desde el ejecutable, además de stdio.
- Esquema OpenAPI equivalente para IAs sin MCP; puente para tool calling de Ollama.

## Diseño de las herramientas

- Entradas en mm enteros, validadas con zod; errores claros en español.
- Salidas con `content` resumido para el modelo y `structuredContent` completo para la UI.
- Ninguna herramienta hace cambios destructivos sin un `confirm: true` explícito (borrar proyecto, sobrescribir).
- Cada aviso lleva `code` estable para que la IA pueda razonar y proponer la corrección.
