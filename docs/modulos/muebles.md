# Sección: Muebles

Segunda entrada del menú. Enfocada en **interfaz y medidas** para muebles de madera y tablero, y también obras menores de albañilería como un asador de ladrillo.

## Objetivo

Diseñar el mueble de forma paramétrica, ver la lista de corte (o de ladrillos), los herrajes, la cotización y los avisos de diseño, y comprobar con una simulación simple que va a aguantar la carga.

## Muebles de madera y tablero

### Generadores

| Generador | Estado | Parámetros principales |
| --- | --- | --- |
| Gabinete, closet, cajonera, biblioteca | hecho, un solo generador | ancho, alto, prof., repisas, puertas, divisiones, cajones y su alto, barra de colgar, zócalo, unión, espesor |
| Correderas ocultas y soft-close | pendiente | hoy solo telescópica de 250 a 550 mm |
| Módulo cocina bajo/alto | pendiente | 600 prof. bajo / 350 alto, zócalo 100–150, cubierta |
| Puertas corredizas de closet | pendiente | solape, cantidad de hojas, riel |
| Escritorio / mesa | pendiente | cubierta, patas o costados, pasacables |
| Cama / banca | pendiente | bastidor de madera maciza, listones |

Todos producen un `FurnitureModel` con paneles posicionados en 3D; la UI los dibuja como cajas y permite arrastrar caras para cambiar medidas.

### Reglas constructivas (`validateFurniture`)

- Pandeo de repisas: luz máxima por espesor (15 mm → 600, 18 mm → 800, 25 mm → 1000). Sugiere divisor o refuerzo.
- Puertas: > 600 mm de ancho avisa; > 2100 mm sugiere dividir. Bisagras por alto (2/3/4/5).
- Cajones: holgura de correderas 12,7 mm por lado o según catálogo; frente con 2–3 mm de luz.
- Profundidad poco habitual (> 650 mm) avisa.
- Uniones visibles: confirmat deja cabezas; propone minifix o tarugos.

### Sistemas de unión

| Sistema | Visible | Resistencia | Costo | Nota |
| --- | --- | --- | --- | --- |
| Confirmat 7x50 | sí (tapa) | alta | bajo | Estándar en talleres. |
| Minifix (excéntrica + perno + tarugo) | no | media-alta | medio | "Sin tornillos visibles". Perforado preciso. |
| Tarugo + cola | no | alta | bajo | No desmontable. |
| Pocket hole | oculto por dentro | media | bajo | Bastidores y madera maciza. |
| Lamello / Clamex | no | alta | alto | Desmontable, profesional. |

### Sistema 32 mm

Perforaciones de 5 mm cada 32 mm en los costados (hilera a 37 mm del canto frontal) para repisas y bisagras; exportable para CNC o plantilla imprimible (ver [objetos.md](objetos.md)).

## Muebles de ladrillo (asador, mesón, jardinera)

- Generador de **asador / parrilla de ladrillo**: ancho, alto de la boca, profundidad, altura del plano de fuego (800–900 mm), chimenea opcional, repisa lateral.
- Aparejo configurable (soga, tizón, inglés) con ladrillo estándar del país (p.ej. 240 x 115 x 71 o 290 x 140 x 70 mm) y junta de 10–15 mm.
- Salida: cantidad de ladrillos (comunes y refractarios para la cámara), mortero (sacos), refuerzos (ángulo o platina para dintel), y cotización.
- Reglas: dintel sobre la boca con apoyo ≥ 150 mm por lado, cámara de fuego con refractario, separación a muros medianeros, altura mínima de chimenea.
- También: mesones de obra para cocina exterior, jardineras y muretes bajos.

## Ensamble para quien lo hace él mismo: sin tornillos a la vista y sin perforaciones milimétricas

El usuario de Handy manda a cortar y arma en casa. El generador elige el **sistema de unión según la habilidad y las herramientas** que el usuario declara y lo que ofrece la tienda:

| Lo que el usuario tiene | Sistema propuesto | Cómo se logra la precisión |
| --- | --- | --- |
| Solo destornillador y taladro básico | Minifix (excéntrica) + tarugo, perforado por la tienda | La tienda hace la **perforación CNC** con el archivo que exporta Handy (donde el servicio exista; se verifica por ciudad). El usuario solo encaja y gira un cuarto de vuelta. |
| Taladro y paciencia | Minifix o tarugos con **plantilla imprimible en 3D** (sección Objetos) | La plantilla fija las posiciones de las brocas de 8 y 15 mm; sin medir. |
| Taladro, sin impresora 3D | Tarugos con **guía de tarugos** comercial y topes de profundidad | Handy entrega las cotas de la guía. |
| Nada de perforar | Uniones por **ranura y encaje** (fondo ranurado, repisas en ranura) y herrajes atornillados desde el interior (escuadras ocultas, clips de bisagra) | Diseño que evita la perforación precisa. |
| Fresadora o acceso a Clamex | Clamex/Lamello desmontable | Opción avanzada, no por defecto. |

Handy siempre muestra lo que ese sistema le exige al usuario (herramientas, tiempo, dificultad de 1 a 5) y la alternativa si no lo tiene. El modo "sin tornillos a la vista" es el **predeterminado** para este usuario.

## Asistente de decisiones

Para cada elección habitual Handy compara costo, dificultad de armado, uso y resultado, y recomienda con la razón:

- **Cajón vs tapa abatible con pistón y bisagra**: un cajón cuesta más (corredera + 5 piezas) y exige precisión, pero es más cómodo para ollas; una tapa con pistón a gas es más barata y fácil de armar, mejor en muebles altos. Handy muestra ambos precios y el movimiento de cada uno en el visor.
- Melamina de 15 vs 18 mm, HDF de 3 vs 5,5 mm de fondo, bisagra recta vs codo según el solape, corredera telescópica vs oculta, tirador vs gola, zócalo fijo vs patas con zócalo clip.
- Comprar el repuesto vs imprimirlo (sección Objetos).

## Trabajo por pieza: seleccionar, aislar, ordenar

Al seleccionar una pieza (un cajón, una puerta, un costado) el panel de propiedades cambia a esa pieza y la **línea de comandos queda acotada a ella**: "poner un lavavajillas aquí", "cambia la corredera por una de 450", "hazlo 20 mm más bajo". Con `/` se **aísla** la pieza en el visor (como la vista local de Blender) para ver el detalle de un herraje o una junta; "Sección" corta el módulo por un plano para ver el interior. Las piezas también se agrupan por módulo, así que un comando puede ir a un módulo completo.

## Movimiento por pieza según el herraje

Cada pieza móvil (puerta, cajón, frente abatible, puerta corrediza) lleva una **especificación de movimiento** derivada del herraje elegido, y el visor la anima en tiempo real:

| Herraje | Movimiento | Parámetros que se leen de la ficha |
| --- | --- | --- |
| Bisagra cazoleta 35 mm | giro sobre eje vertical | ángulo máximo (95°, 110°, 155°), overlay, soft-close, clip |
| Corredera telescópica / oculta | traslación hacia el frente | extensión (¾, total, sobreextensión), carga (25/30/40 kg), soft-close o push-open, holgura lateral |
| Sistema abatible (Aventos y similares) | giro sobre eje horizontal, pliegue o elevación paralela | alto del frente admitido, peso, ángulo |
| Corredera de puerta | traslación lateral | solape, cantidad de hojas, carga |
| Pata plegable, mesa extensible | giro o traslación compuesta | rango |

El panel de la pieza muestra el herraje, los parámetros, un control de apertura (0–100 %) y un botón de animar. Los modelos 3D de los herrajes son **genéricos paramétricos de Handy** (bisagra 35, corredera, abatible) con su ficha de movimiento; opcionalmente se importa el STEP del fabricante (Hettich, Häfele, Blum) cuando el usuario quiere el modelo exacto. Las referencias de la tienda (Madecentro, Homecenter) se mapean a un genérico: cuando Claude está conectado puede buscar herrajes compatibles con la medida y la carga, proponerlos y fijar el movimiento al elegido. Detalle en [../investigacion/herrajes-3d-y-armado.md](../investigacion/herrajes-3d-y-armado.md). Handy detecta colisiones durante el movimiento y avisa con la corrección.

### Comprobador de colisiones (hecho, nivel 1)

`checkMotionCollisions(model, obstacles)` en `@handy/core` recorre la apertura de cada pieza móvil (giro de bisagra sobre la cara frontal, traslación de corredera, abatible) en 24 pasos, calcula su caja envolvente en cada instante y la compara con las piezas fijas del mueble y con **obstáculos** externos: muros, la puerta abierta de un lavavajillas, otro mueble. Reporta el primer instante del choque con el ángulo o el recorrido y una sugerencia (bisagra de menor ángulo, tope, separar el mueble). Los solapes que ya existen en reposo se ignoran. Disponible en la CLI (`--wall-left`, `--wall-right`) y en el MCP (`check_collisions` y `obstacles` en `design_cabinet`).

Siguientes niveles: cajas orientadas (OBB) en vez de envolventes para menos falsos positivos, obstáculos tomados automáticamente del espacio (muros, aberturas y muebles vecinos de la sección Espacios) y de los electrodomésticos con su barrido de puerta, y colisión entre dos piezas móviles a la vez (dos puertas en esquina).

## Electrodomésticos y comandos de reemplazo

"Poner un lavavajillas Electrolux donde está este cajón" se resuelve así: se identifica la pieza, se busca el modelo en el catálogo (o la IA sugiere uno similar con medidas estándar: 598 × 820 × 575 para lavavajillas de 60 cm), se reemplaza el módulo por un hueco con el volumen fantasma del aparato, se recalculan precio, servicios y colisiones. Biblioteca inicial: lavavajillas, horno, estufa, cubierta de inducción, campana, refrigerador, lavadora, microondas; cada uno con medidas, holguras de instalación, conexiones (agua, desagüe, gas, eléctrica) y potencia.

## Servicios del mueble: desagüe, agua, gas, eléctrica

Cuando un módulo lleva fregadero, estufa o electrodoméstico, Handy calcula y dibuja en el muro los puntos de conexión con reglas por país (`packages/arch/data/<cc>/plumbing.json`, `electrical.json`): altura del desagüe del fregadero (típico 450–500 mm, bajo el sifón), salidas de agua (550–600 mm), entrada de gas para la estufa (500–600 mm, desplazada del eje del aparato), toma del lavavajillas (300 mm, en el módulo vecino) y de la campana (1 800–2 000 mm). Las reglas citan norma (NTC 1500 y RETIE en Colombia) y se muestran como rango, no como valor único.

## Iluminación integrada y cableado

Si el mueble lleva luces (tiras LED bajo alacena, luz interior con sensor de puerta, perfil en repisa), Handy añade driver, metros de tira y cable a la lista, propone el **recorrido del cable** (por el fondo de 3 mm, por ranura en costados o por zócalo) con las perforaciones necesarias y lo dibuja en el visor y en el plano de armado.

## Ensamble sin tornillos a la vista

Es una opción de todo el mueble. Al activarla, el generador cambia confirmat por minifix + tarugo o tarugo encolado en todas las juntas visibles, usa bisagras clip y correderas ocultas, deja confirmat solo donde no se ve (zócalo, trasera) y actualiza la lista de herrajes, el precio y el plano de armado. El visor resalta las juntas afectadas y el asistente explica el cambio.

## Estructuras en perfiles de acero, aluminio y drywall

Bases de mesa, estanterías de marcos, estructura de mesones y asadores, bastidores. Despiece lineal de barras, uniones según habilidad y mixto con madera. Ver [metal.md](metal.md).

## Simulación de esfuerzos

Cada mueble puede evaluarse con cargas típicas (libros 60 kg/m², ropa, TV, persona sentada) para ver deformación y zonas críticas. Ver [estructura.md](estructura.md).

## Asistente estético y constructivo

- **Colorimetría**: a partir del decorado (p.ej. "Roble Americano") propone combinaciones (monocromo, complementario, análogo) para frentes, cuerpo e interiores, con el catálogo de decorados de los fabricantes locales.
- **Texturas**: textura del decorado en el visor con la veta correcta según `grain`.
- **Proporciones**: frentes balanceados, alturas de cajones progresivas, módulos estándar (cocina 150/300/450/600/900).
- **Armado**: orden de montaje, posición de herrajes y plano de armado paso a paso.

## Instrucciones de armado

Al terminar, Handy genera instrucciones visuales paso a paso desde el modelo (PDF sin texto, HTML animado). Ver [armado.md](armado.md).

## Exportaciones

CSV y PDF de lista de corte, DXF por pieza, plano de armado, glTF/OBJ para Blender ([exportacion.md](exportacion.md)) y más adelante nesting por tablero.

## Preguntas abiertas

- Formatos de tablero por país (1830x2500, 1830x2750, 2150x2440, 1220x2440) y espesores comunes.
- Enchapado: descontar o no el canto de 1 mm en la medida de las piezas.
- Aserradero corta a medida (precio por corte) o el usuario corta: afecta la cotización.

## Cubiertas y esquinas redondeadas

Es el primer paso hacia muebles con curvas, pensado para lo que se puede hacer en casa: la tienda corta **rectangular** y el redondeo se hace después.

- **Cubierta sobre un mueble de tablero.** "ponle cubierta", o al crearlo: "gabinete de 120 x 90 x 60 con 2 puertas y cubierta". Va en el mismo tablero, vuela 20 mm del frente ("vuelo de 3 cm" lo cambia) y su espesor cuenta dentro de la altura total: el cuerpo del mueble baja lo que mide ella. Una isla siempre lleva cubierta.
- **Esquinas redondeadas.** "esquinas redondeadas", "radio 8 cm", "esquinas rectas". Contra un muro se redondean las dos del frente; en un mueble suelto, las cuatro. "redondea las 4 esquinas" lo fuerza.
- **Mesa de tubo.** Lo mismo sobre su cubierta: "mesa de tubo de 140 x 75 x 70 con esquinas redondeadas".

Qué cambia en el resto de Handy:

- **Despiece:** la pieza sale rectangular en el plano de corte. Al final hay una sección "Esquinas redondeadas" con qué redondear y la **plantilla de cada radio a tamaño real**, con una regla de 100 mm para comprobar que la impresora no cambió la escala. La plantilla se recorta por la línea gruesa y se apoya en la esquina con sus dos tramos rectos a ras de los cantos.
- **Tapacanto:** el largo descuenta lo que cada esquina cambia de recto a arco. En la curva va tapacanto de PVC delgado.
- **Armado:** un paso "Redondea las esquinas" antes de fijar la cubierta, con el método: caladora 2 mm por fuera de la línea, y lija en taco o router con broca de copiar hasta la línea.
- **Visor:** la cubierta se dibuja curva. Para solapes y choques cuenta el cuerpo del mueble, sin el vuelo.
- **Blender:** la pieza sale como caja con el radio anotado en sus datos (`cornerRadiusMm`), para biselarla allá.

Límites: el radio va de 10 mm a la mitad del lado corto. Solo se redondean cubiertas horizontales, y las cuatro esquinas llevan el mismo radio. La cubierta es del mismo tablero del mueble, o de un mesón por metro: "cubierta de granito" (ver "Mesón por metro"). No hay frentes ni costados curvos, ni formas libres: eso pide tablero flexible y molde, que es trabajo de taller.

## Cocina por módulos

Con un muro seleccionado, "cocina" arma de una vez una cocina lineal sobre el tramo libre: bajos de 90 x 60 con mesón y zócalo, y altos de 70 x 35 a 1,5 m del piso. Si le dices con qué electrodomésticos, les guarda el sitio.

| Escribes | Sale |
| --- | --- |
| "cocina" | La cocina en el tramo libre más largo del muro, hasta 4 m |
| "cocina de 2,4 m" | Con ese largo total. Los electrodomésticos cuentan dentro del largo. También vale "cocina en 2,4 m", con la unidad |
| "cocina a 20 cm de la izquierda" | Arranca a esa distancia de la esquina izquierda |
| "cocina sin altos" | Solo bajos y mesón. También vale "cocina sin muebles altos" o "cocina sin alacenas" |
| "cocina con nevera y lavavajillas" | Con sitio para esos dos aparatos |
| "cocina con electrodomésticos" | Con nevera, lavavajillas y horno |
| "cocina con nevera y horno" | Con nevera y con el horno en su mueble. Si en el muro no hay punto de gas, la estufa eléctrica va encima de ese mueble. Ver "Horno sin punto de gas" |
| "cocina con nevera y horno de torre" | Con nevera y, a su lado, una torre con el horno a la altura de la vista. Ver "Horno de torre" |
| "cocina con nevera de 185 cm de alto" | Con la nevera de ese alto, y el mueble puente acomodado a ella. Ver "Mueble puente sobre la nevera" |
| "cocina con nevera sin puente" | Con nevera y sin el mueble puente que va sobre ella |
| "cocina con nevera, lavavajillas y tomas" | Con sitio para esos dos aparatos, y además con sus tomas. Ver "Tomas de la cocina" |
| "cocina en L" | En dos muros, con un esquinero en la esquina. Ver "Cocina en L" |

Se pueden juntar: "cocina de 2,4 m con nevera a la derecha sin altos".

Cómo decide:

1. **Usa lo que ya hay en el muro.** El módulo del lavaplatos (80 cm, de puertas y sin repisa) se centra sobre su desagüe. El de la estufa (60 cm, abierto para que la válvula quede a la mano) se centra sobre el punto de gas. Por eso conviene poner primero "punto de lavaplatos" y "punto de gas". Un electrodoméstico que ya esté apoyado en ese muro se queda donde está: la cocina lo rodea, no lo mueve ni lo repite.
2. **Electrodomésticos**, si los pides:
   - La **nevera** va en una punta de la cocina, con 25 mm de aire a cada lado. No lleva mesón encima. Si la cocina lleva altos, sobre ella va su mueble puente.
   - El **lavavajillas** va pegado al módulo del lavaplatos, bajo el mesón y con un mueble a cada lado. Si en ningún lado queda ese mueble porque ahí termina la fila, va en la punta con un costado de remate. Ver "Costado de remate".
   - El **horno** va dentro de un mueble propio de 60 cm, "Bajo horno", junto al módulo de la estufa. Si en la fila no hay punto de gas, ese mueble es la zona de cocción: va lejos del lavaplatos y de la nevera, y la estufa eléctrica o de inducción va encima. Ver "Horno sin punto de gas".
   - El **horno de torre** va en una torre de 60 cm junto a la nevera, con el horno a la altura de la vista. Ver "Horno de torre".
   - La **estufa de piso** va sobre el punto de gas, en lugar del módulo de la estufa.
   - Lo que no cabe no se coloca: la cocina sale sin ese aparato y la respuesta dice por qué.
3. **Llena el resto** con módulos iguales de hasta 80 cm: más ancho, la repisa se pandea. Junto a la estufa o al horno va una cajonera para ollas y cubiertos, si queda un módulo de 40 cm o más; lo demás, puertas. Un mueble de puertas pegado a la nevera, o a otro aparato que sobresalga del frente de los muebles, mide 60 cm o menos y lleva una sola puerta que abre hacia el otro lado, para que no choque con él. El módulo del lavaplatos, que es de dos puertas, queda al menos a 15 cm de la nevera; el hueco que sobre se tapa con una regleta.
4. **Mesón por tramos.** Si nada lo interrumpe es un solo mesón: lo lleva el primer módulo y cubre toda la fila; los demás van debajo, con el cuerpo 18 mm más bajo. El lavavajillas queda debajo y no lo corta. La nevera de la punta lo acorta. Una estufa de piso, o una nevera que ya estaba en medio del muro, lo parten: cada tramo lleva su mesón y la respuesta dice cuánto mide cada uno ("El mesón va en 2 tramos: 2000 y 650 mm."). Si un tramo mide más de 2,44 m, avisa: no sale de un tablero, y se hace con unión o se compra postformado o en piedra.
5. **Altos** donde el muro está libre a esa altura: saltan las ventanas, dejan libre sobre la estufa para la campana (también sobre el mueble del horno, cuando la estufa va encima de él) y no van sobre la nevera, ni sobre otro aparato que pase de 1,2 m de alto. El alto vecino a la nevera también lleva una sola puerta que abre hacia el otro lado. Sobre la nevera va un mueble aparte, el puente: ver "Mueble puente sobre la nevera".
6. **Remates.** Un hueco de menos de 30 cm se deja para una regleta, y lo dice.

Queda seleccionado el primer mueble de la fila. Cada módulo es un mueble normal: se ensancha, se le cambian puertas por cajones, se mueve o se quita como cualquier otro, y un "deshacer" quita la cocina entera, con los electrodomésticos y las tomas que colocó. Después de deshacer queda seleccionado el muro, listo para escribir lo que siga. Pasa igual si lo seleccionado era un mueble de la cocina o una de sus tomas.

### Cocina con electrodomésticos

Los aparatos se nombran después de la palabra "cocina": "cocina con nevera, lavavajillas y horno", "cocina con estufa de piso y nevera".

| Se escribe | Aparato | Se le puede decir |
| --- | --- | --- |
| nevera, refrigerador, nevecón, frigorífico | Nevera | El ancho: "cocina con nevera de 90 cm". La punta: "cocina con nevera a la derecha", "cocina con nevera pegada a la izquierda". El alto: "cocina con nevera de 185 cm de alto" |
| lavavajillas, lavaplatos eléctrico | Lavavajillas | El ancho: "cocina con nevecón de 91 y lavavajillas de 45" |
| horno, horno bajo | Horno | Nada: va en un mueble de 60 cm |
| horno de torre, horno en torre, torre de horno, torre para el horno, horno en columna, torre | Horno en torre | Nada: la torre es de 60 cm. Ver "Horno de torre" |
| estufa de piso, estufa con horno | Estufa de piso | El ancho: "cocina con estufa de piso de 76 cm" |
| con electrodomésticos, con aparatos | Nevera, lavavajillas y horno | Dejar uno por fuera: "cocina con electrodomésticos sin horno" |

- "estufa" y "lavaplatos" a secas no piden un aparato. Sus módulos salen de los puntos de gas y de lavaplatos, como siempre.
- "estufa eléctrica", "estufa de inducción", "placa de inducción" y "vitrocerámica" tampoco: la estufa eléctrica va sobre el mueble del horno, y lo que se pide es el horno. Ver "Horno sin punto de gas".
- "cocina con nevera a 20 cm de la izquierda" hace dos cosas: la cocina arranca a 20 cm y la nevera va en esa punta.
- La cocina toma un aparato de cada tipo.
- El ancho se lee pegado al nombre ("nevera de 90 cm") o después de una o dos palabras, y entonces con la unidad: "nevera grande de 90 cm", "estufa de piso a gas de 76 cm". Lo que describe al aparato no es su ancho: "de 2 puertas", "de 300 litros", "de 4 fuegos", "de 2 niveles", "de 1,8 m de alto". Ese último, junto a la nevera, es su alto.
- Entre el nombre de la nevera y su punta caben el ancho y pocas palabras más: "cocina con nevera de 90 cm de ancho a la derecha". "nevera que abra a la derecha" habla de la puerta, no de la punta.
- Para dejar un aparato por fuera valen "sin", "no", "nada de" y el "no" después del nombre: "cocina con horno, no me pongas nevera", "cocina con horno pero nevera no", "cocina sin nada de electrodomésticos". "No olvides el horno" lo pide.
- Microondas, lavadora y secadora no entran en la orden. Con "cocina con horno y microondas" la cocina sale igual, y la respuesta termina recordando que lo demás se pone aparte: clic en el muro y su nombre. La torre de otra cosa tampoco: "torre de microondas", "microondas en torre", "torre de lavadora", "lavadora y secadora en torre", "torre de despensa", "torre despensera" o "torre para la nevera" no ponen horno, y la respuesta dice que lo demás va aparte. Si nombra la nevera, la nevera sí va.

Medidas y sitio de cada uno:

| Aparato | Ancho de costumbre | Ancho que acepta | Dónde queda | Para colocarlo hace falta |
| --- | --- | --- | --- | --- |
| Nevera | 700 | 500 a 1000 | En una punta, en un hueco 50 mm más ancho que ella | Nada más |
| Lavavajillas | 600 | 450 a 600 | Junto a "Bajo lavaplatos", en el piso, bajo el mesón | Punto de lavaplatos |
| Horno | 600, el de su mueble | No se le dice | Dentro de "Bajo horno". Con punto de gas en la fila, junto a "Bajo estufa"; sin él, en un tramo libre, a 300 mm o más del lavaplatos y de la nevera, con su puerta libre. El aparato se dibuja entre los costados del mueble: 564 de ancho, a 118 mm del piso | Con punto de gas en la fila, que haya salido el módulo de la estufa. Sin él, nada más |
| Estufa de piso | 600 | 500 a 900 | Sobre el punto de gas. No sale "Bajo estufa" | Punto de gas |
| Horno de torre | 600, el de la torre | No se le dice | En una torre junto a la nevera nueva; sin ella, en la punta más lejana del lavaplatos. El aparato va en la caja del medio: 564 de ancho, a 738 mm del piso | Que la punta esté libre a toda la altura de la torre |

Un ancho fuera de esos límites detiene la orden y no coloca nada: "cocina con nevera de 2,4 m" responde "Nevera: el ancho va de 500 a 1000 mm; pediste 2400." Si ese ancho de nevera solo puede ser un alto, de 1400 a 2100 mm, la respuesta enseña a decirlo: "cocina con nevera de 1,85 m" responde "Nevera: el ancho va de 500 a 1000 mm; pediste 1850. ¿Es el alto? Di "nevera de 185 cm de alto"."

La nevera sale de 1750 mm de alto. Se le puede decir otro, de 1400 a 2100 mm: "cocina con nevera de 185 cm de alto", "de 1,85 m de alto", "de 180 cm de altura", "de alto 185 cm", "alta de 185 cm", "(185 cm de alto)", o con el ancho, "cocina con nevera de 80 cm y 190 cm de alto". En unas medidas, "cocina con nevera de 80 x 185", el segundo número es el alto si cae entre 1400 y 2100. Con la palabra antes del número, el alto cuenta desde 1 m: "nevera alta de 80 cm" sigue siendo una nevera de 80 cm de ancho. Fuera de esos límites también detiene la orden: "Nevera: el alto va de 1400 a 2100 mm; pediste 2500." El alto solo se lee junto a la nevera: en "cocina con nevera y lavavajillas de 82 cm de alto" no es el de ella. Con el alto dicho se mide todo lo que mira hasta dónde llega la nevera: si entra en el cuarto, si cabe bajo una ventana alta, si tapa un interruptor y a qué altura va su mueble puente.

**La punta de la nevera.** Va en la que pidas. Si no dices nada, la escoge Handy: del lado del lavaplatos y lejos de la estufa, para que queden en fila nevera, lavaplatos y estufa. Sin puntos en el muro va a la izquierda, salvo que solo a la derecha haya una toma a menos de un metro. Si la punta escogida no sirve, prueba la otra y lo cuenta: "Nevera: a la derecha, queda a menos de 30 cm de la estufa. Va a la izquierda."

**Cuando algo no cabe.** El aparato se queda sin colocar, la cocina sale sin él y la respuesta trae el motivo con sus medidas. Por ejemplo, en un muro de 2,29 m con el punto de lavaplatos a 1,2 m de la izquierda, "cocina con nevera y lavavajillas" coloca la nevera y dice: "Lavavajillas: sin colocar. Pide 600 mm junto al lavaplatos y un mueble de 300 al otro lado, para apoyar el mesón. Hay 615 mm a la izquierda del lavaplatos y 125 a la derecha." Después del lavavajillas quedarían 15 mm, y el costado de remate mide 18.

| Aparato | Se queda sin colocar si |
| --- | --- |
| Nevera | El cuarto es más bajo que ella: 1,75 m, o el alto que le digas. La cocina quedaría sin un mueble de 30 cm. O ninguna punta sirve: hay una ventana, una puerta, una columna u otro mueble; queda encima de un punto de agua o de gas; tapa un interruptor; queda a menos de 15 cm del lavaplatos o a menos de 30 cm de la estufa, también de una estufa de piso que ya estaba pegada a la cocina; o le quita el sitio al módulo del lavaplatos o al de la estufa |
| Lavavajillas | No hay punto de lavaplatos en el tramo. O no cabe junto al lavaplatos con un mueble al otro lado, ni en la punta con su costado de remate: no le quedan 18 mm para el tablero, lo siguiente es un aparato bajo como una estufa de piso o una lavadora, o el costado nacería con un aviso |
| Horno | Con punto de gas en la fila: no salió el módulo de la estufa, o no hay 60 cm libres a su lado. Sin punto de gas: no hay un tramo libre donde quepan sus 60 cm a 30 cm o más del lavaplatos y de la nevera, o en todos los sitios donde cabe algo del cuarto queda a menos de 80 cm de su puerta. O hay una estufa de piso, que ya trae horno: la que pediste, o una que ya estaba en la fila o pegada a ella. Sin punto de gas en la fila, también la que pediste y ya estaba en el muro, aunque quede lejos |
| Estufa de piso | No hay punto de gas en el tramo. No cabe sobre él: si la pediste más ancha de 60 cm, queda "Bajo estufa" en su lugar. O la cocina quedaría sin ningún mueble |
| Horno de torre | El cuarto es más bajo que la torre. No queda un mueble de 30 cm a su lado. O ninguna punta sirve: ver "Horno de torre". Con una estufa de piso sobra, como el horno bajo |

**Costado de remate.** Cuando el lavavajillas no cabe junto al lavaplatos con un mueble de 30 cm al otro lado, porque ahí termina la fila, va en la punta con un costado de remate: un tablero de melamina de 18 mm, de pie contra el muro, que cierra la punta, tapa el costado del aparato y sostiene el mesón.

- Primero se prueba como siempre, en los dos lados. Si sale, nada cambia. Solo si no sale en ningún lado se prueba con costado, en el mismo orden de lados: el contrario a la estufa; sin estufa, el de menos espacio libre.
- El lavavajillas va pegado al módulo del lavaplatos y el costado justo después de él. Vale si lo que queda hasta lo siguiente es menos de 30 cm, y lo siguiente es la punta de la fila o un aparato alto: una nevera, nueva o que ya estaba, o la torre. Ese sobrante es un remate con su regleta, como siempre. Junto a una estufa de piso, una lavadora, una secadora u otro aparato bajo no se pone: el mesón seguiría por encima, o la cajonera de la estufa cambiaría de lado. Queda el motivo de siempre.
- El costado mide 18 mm a lo largo del muro, 882 de alto (lo que queda bajo el mesón) y 618 de fondo, al ras de los frentes. Lleva canto en el frente. Es un mueble más de la fila, "Costado de remate": el mesón cubre el lavavajillas y termina sobre él.
- Lo demás no se mueve: los otros módulos, la nevera, la torre, el horno, la estufa y los altos quedan donde quedaban sin el lavavajillas. La toma del lavavajillas, si se piden las tomas, sale como siempre.
- Se ensaya antes de ponerlo: si nacería con un aviso que no sea el de no perforar o el de una puerta que no abre del todo (por ejemplo, frente a una puerta del muro vecino), no se pone y queda el motivo de siempre.
- La respuesta lo cuenta aparte de los bajos: "1 costado" y, en la fila, "Costado 18". Y trae una nota: "Costado de remate: cierra la punta junto al lavavajillas y sostiene el mesón. Va del mismo tablero, fijado al piso con dos escuadras."
- Entra al despiece y al precio con dos escuadras de 40 mm, sus tornillos y dos tornillos para el mesón. Su manual dice en un paso cómo se fija al piso. Seleccionado, es un solo tablero: se mueve, se quita o se le pide "¿cómo se arma?"; no lleva puertas, cajones ni repisas.

Por ejemplo, en un muro de 1,6 m con "punto de lavaplatos a 1,1 m de la izquierda", "cocina con lavavajillas" da:

> Cocina de 1600 mm en el muro norte, desde 0 mm de la izquierda: 1 bajo(s) con mesón corrido, 1 costado, 1 electrodoméstico(s) y 2 alto(s). De izquierda a derecha: Costado 18 · Lavavajillas 600 · Bajo lavaplatos 800.

El lavaplatos va de 700 a 1500, el lavavajillas de 100 a 700 y el costado de 82 a 100. Queda un remate de 82 mm contra el muro. Antes, la misma orden salía sin lavavajillas: "Hay 700 mm a la izquierda del lavaplatos y 100 a la derecha". Con el lavaplatos a 3,5 m en un muro de 4 m no cambia nada: a la izquierda cabe con sus bajos, como siempre.

**Qué va primero.** El orden es siempre el mismo. Primero se acomodan los módulos del lavaplatos y de la estufa sobre sus puntos. Después los aparatos: nevera, estufa de piso, lavavajillas y horno. La nevera, el lavavajillas y el horno no les quitan el sitio a esos módulos. El horno de torre va justo después de la nevera: los módulos del lavaplatos y de la estufa se acomodan en lo que queda, y la torre no les quita el sitio. Y el horno, que va de último, no mueve la nevera ni el lavavajillas.

**Un ejemplo completo.** En un muro de 4 m, con un clic en el muro, se escriben una tras otra: "punto de lavaplatos a 1,2 m de la izquierda", "punto de gas a 1,1 m de la derecha" y "cocina con nevera y lavavajillas". Cada punto queda seleccionado al crearlo; otro punto de agua o de gas, o la cocina, escritos ahí van al mismo muro. Handy responde:

> Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s) y 5 alto(s). De izquierda a derecha: Nevera 700 · Bajo lavaplatos 800 · Lavavajillas 600 · Bajo 1 325 · Bajo estufa 600 · Cajonera de cocina 800. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 625 · Alto 3 625 · Alto 4 800.

Los altos son cinco porque el mueble puente de la nevera cuenta entre ellos. Después vienen las notas. Entre ellas: el remate de 125 mm junto a la nevera, los calados del mesón, la altura del puente, la puerta única del alto vecino a la nevera y, al final, "Falta por conectar: Nevera (una toma eléctrica); Lavavajillas (una toma eléctrica). Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final." Es una respuesta larga: en el visor el aviso dura más cuanto más largo es, hasta un minuto, y se cierra con un clic.

**Conexiones.** La cocina no crea puntos de agua ni de gas, y solo crea tomas si se le piden: ver "Tomas de la cocina", más abajo. Sin pedirlas, la línea "Falta por conectar" dice a qué aparato le falta qué, y el aviso `missing-connection` sigue en pantalla hasta que haya una toma a menos de un metro del aparato. Hay dos caminos. Uno, el que dice esa frase: deshacer y pedir la cocina otra vez con "y tomas" al final. Sin deshacer no sirve: la cocina ya ocupa el muro y la orden repetida responde que no hay tramo libre. Otro: poner la toma a mano, como cualquier toma, en el muro. Después de la cocina queda seleccionado un mueble: haz clic otra vez en el muro y escribe, en el ejemplo, "toma a 40 cm de la izquierda". Queda detrás de la nevera y le quita el aviso. Si la escribes con el mueble todavía seleccionado, Handy no lo mueve: responde "Eso va en el muro, no en Bajo lavaplatos: haz clic en el muro norte y escríbelo otra vez."

**Aparatos que ya estaban en el muro.** En la respuesta salen marcados: "Nevera 700 (ya estaba)". Si pides uno que ya está, no lo repite: "Nevera: ya está en este muro. Queda en su sitio." Un lavavajillas o una lavadora que ya estaban quedan bajo el mesón si caben debajo y tienen mueble a los dos lados. Los puntos de agua o de gas que quedan detrás de un aparato son de ese aparato: el desagüe de una lavadora no se toma por el del lavaplatos. Y en una fila con aparatos dentro, nuevos o que ya estaban, si un punto de gas o de agua queda en un tramo donde no cabe su módulo, el mueble que va delante se acomoda: abierto sobre el gas, sin repisa sobre el desagüe y nunca cajonera sobre el agua. Si el aparato quedó en la punta, fuera de la fila, no se acomoda: sale el aviso de siempre.

**Cuándo "cocina" no es la orden.**

- "nevera en la cocina" o "toma en la cocina": con "en la", "de la" o "para la", la palabra nombra el cuarto. Sale una nevera suelta o una toma, no una cocina.
- "mueble de cocina" o "cajonera de cocina" piden un mueble suelto.
- Con la habitación seleccionada en vez de un muro, "cocina con nevera y lavavajillas" o "hazme una cocina" responden: 'La cocina se arma sobre un muro: haz clic en el muro y escribe "cocina" o "cocina con nevera y lavavajillas".' Si la frase no arranca pidiendo la cocina, "cocina" es el nombre del cuarto: "tomas de cocina" o "agranda la cocina" siguen su camino de siempre.
- Con un mueble seleccionado, "cocina", una toma o un punto de agua o de gas no lo tocan: Handy responde que eso va en el muro.
- "toma de cocina a 1 m de la izquierda", "2 tomas de cocina", "interruptor de cocina", "enchufe para cocina a 50 cm de la derecha" o "toma con protección de cocina a 1 m de la izquierda": la toma va antes y "cocina" solo dice de dónde es. Con el muro seleccionado sale ese punto eléctrico, no una cocina. Para pedir la cocina con sus tomas, las tomas van después: "cocina con tomas".

### Horno sin punto de gas

Una cocina eléctrica o de inducción no tiene punto de gas. Ahí el horno se pide igual, "cocina con horno", y su mueble "Bajo horno" pasa a ser la zona de cocción: la estufa va encima, empotrada en el mesón.

Pasa cuando se pide el horno y en la fila no hay punto de gas. Cuenta el punto que queda dentro del tramo de la cocina. Uno que está más allá de donde termina la fila, o detrás de un aparato que ya estaba, no cuenta. Con una estufa de piso, pedida o que ya estaba, el horno sigue sobrando: "Horno: sin colocar. La estufa de piso ya trae horno." La pedida cuenta aunque ya estuviera en el muro, lejos de la fila. Una que nadie pidió y queda lejos de la fila no cuenta.

Con punto de gas en la fila nada cambia: el horno va junto al módulo de la estufa, con altos encima, y los motivos de cuando no sale son los de siempre.

| Escribes | Sale |
| --- | --- |
| "cocina con horno", "cocina con nevera y horno", "cocina con electrodomésticos" | El horno en su mueble, con la estufa eléctrica encima |
| "cocina con horno y estufa eléctrica", "cocina con horno y estufa de inducción", "cocina con horno eléctrico", "cocina con horno y vitrocerámica" | Lo mismo que pedir solo el horno |
| "cocina con estufa de inducción", sin horno | La cocina de siempre, sin zona de cocción. La respuesta termina diciendo cómo pedirla |
| "cocina con estufa de inducción y horno sin nevera" | Lo que dice esa frase: "y horno" justo después de la estufa, aunque la orden siga con una negación |

Las palabras de la estufa eléctrica no cambian nada más de la orden: los aparatos, sus anchos, la punta de la nevera, el arranque, el largo, "sin altos", el puente y las tomas se leen igual con ellas que sin ellas. La frase de ayuda es: "Para marcar la zona de cocción de la estufa eléctrica, deshaz y pide la cocina otra vez con "y horno" justo después de la estufa: la estufa va sobre el mueble del horno." Va justo después y no al final porque "sin lavavajillas y horno" niega los dos. Sale solo si seguirla sirve: Handy ensaya la cocina con el horno y la frase sale si su mueble saldría como zona de cocción. No sale con un punto de gas en la fila, aunque no haya salido el módulo de la estufa, ni si el horno no cabría. Negada no pide nada: "cocina sin estufa eléctrica".

**El mueble** es el de siempre: 60 cm, abierto, con el horno entre sus costados a 118 mm del piso y un recorte al fondo para el enchufe y la ventilación.

**Dónde va.** En un tramo libre de la fila, sin montarse en nada, a 300 mm o más del módulo del lavaplatos y a 300 mm o más de cualquier nevera: la que coloca la cocina, con su hueco; una que ya estaba en ese muro, aunque esté separada de él hasta 60 cm; o una del muro vecino que llegue hasta la esquina.

Su puerta queda libre: no va donde un mueble, un aparato o una columna del cuarto quedaría a menos de 800 mm de su frente, con la misma regla del aviso de espacio al frente. Por ejemplo, una nevera del muro vecino a 70 cm de la esquina. El muro de enfrente no cuenta aquí: en un cuarto angosto el aviso sale igual. Y si hay otro sitio, no queda delante de un punto de agua o de desagüe que esté bajo el mesón.

Con módulo del lavaplatos:

1. Lado: el contrario a la nevera, para que queden en fila nevera, lavaplatos y cocción. Sin nevera, o con una a cada lado, el lado con más espacio libre; si hay lo mismo, el derecho.
2. Si el lavavajillas está de ese lado, el horno va pegado a él.
3. Si no, entre el lavaplatos y el horno queda un mueble de 600 mm. Si el espacio no da para tanto, de 300 a 599.
4. Si después del horno sobrarían menos de 300 mm, el horno se corre hasta el final y el mueble de en medio crece. Hacia una nevera no se corre: de ella siempre quedan 300.
5. Si junto al lavaplatos no cabe, prueba el tramo libre que siga de ese lado, y después el otro lado. Lo mismo si donde cabe algo estorba su puerta o queda delante de un punto de agua.

Sin módulo del lavaplatos va hacia la punta contraria a la nevera. Sin nevera, o con una a cada lado, hacia la derecha. Deja un mueble de 300 mm en esa punta si el tramo da para eso y para otro mueble al otro lado, es decir, si mide 1200 mm o más. Si no, va en la punta.

La nevera, el módulo del lavaplatos y el lavavajillas quedan donde quedan sin pedir el horno. La punta de la nevera no cambia por él.

**Lo que trae ser la zona de cocción:**

- Sobre "Bajo horno" no va mueble alto: queda libre para la campana, y la respuesta lo dice: "Sobre la estufa dejé libre para la campana."
- La cajonera va en el mueble de al lado, como junto a una estufa de gas, si mide 40 cm o más.
- Con tomas, sobre "Bajo horno" no va toma de mesón. La del horno sale como siempre, detrás de él. La estufa eléctrica no recibe toma: lleva su propio circuito.
- La respuesta trae dos notas. Una nueva: "Bajo horno: en este tramo no hay punto de gas, así que la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz, pon "punto de gas a 1 m de la derecha" y pide la cocina otra vez." Y la del recorte, que ya salía: "Bajo horno: al fondo se le hace un recorte para el enchufe y la ventilación del horno."
- Si el punto de gas queda justo en el borde de la cocina, a menos de 40 mm de una punta y fuera de ella, el mueble de esa punta va abierto por la válvula. Entonces la nota nueva no dice que no hay gas: "Bajo horno: el punto de gas de 3000 mm queda en el borde, fuera de la cocina. Por eso la estufa va encima, eléctrica o de inducción, con su calado en el mesón y su propio circuito. Si tu estufa es de gas, deshaz y pide la cocina de modo que ese punto quede dentro."
- Si solo cupo delante de un punto de agua, otra nota lo dice: "Bajo horno: queda delante del punto de agua de 1500 mm. No cupo en otro sitio."
- En una cocina corta, si a los lados de la campana no quedan 300 mm para un alto, la nota lo dice así, y no culpa a una ventana: "No quedó tramo para muebles altos: a los lados de la campana sobran menos de 300 mm."

**Tres ejemplos**, en un muro de 4 m sin punto de gas:

| Antes | Orden | Fila de bajos |
| --- | --- | --- |
| "punto de lavaplatos a 1,2 m de la izquierda" | "cocina con nevera, lavavajillas y horno" | Nevera 25 a 725 · Bajo lavaplatos 875 a 1675 · Lavavajillas 1675 a 2275 · Bajo horno 2275 a 2875 · Cajonera 2875 a 3437 · Bajo 3437 a 4000 |
| "punto de lavaplatos a 1,2 m de la izquierda" | "cocina con nevera y horno" | Nevera 25 a 725 · Bajo lavaplatos 875 a 1675 · Cajonera 1675 a 2275 · Bajo horno 2275 a 2875 · dos bajos de 2875 a 4000 |
| Nada | "cocina con horno" | Cuatro muebles de 0 a 3100, el último de cajones · Bajo horno 3100 a 3700 · Bajo de 300 en la punta |

En los tres, los altos saltan el tramo del "Bajo horno".

**Cuando no cabe** no se coloca, la cocina sale sin horno y el motivo dice cuánto pide y cuánto hay. En un muro de 2,4 m con el punto de lavaplatos en el centro, "cocina con nevera y horno" responde: "Horno: sin colocar. Pide 600 mm, a 300 o más del lavaplatos y de la nevera. Hay 125 mm libres a la izquierda del lavaplatos y 725 a la derecha." Sin lavaplatos dice el tramo más largo: "Horno: sin colocar. Pide 600 mm, a 300 o más de la nevera. El tramo libre más largo mide 550 mm." Si cabe pero en todos los sitios algo estorba su puerta, dice qué: "Horno: sin colocar. Donde cabe, Alacena quedaría a menos de 800 mm de su frente y la puerta no abriría."

### Horno de torre

El horno a la altura de la vista, en una torre junto a la nevera. Se pide con "cocina con nevera y horno de torre".

| Escribes | Sale |
| --- | --- |
| "cocina con horno de torre", "cocina con horno en torre", "cocina con torre de horno", "cocina con torre para el horno", "cocina con horno en columna", "cocina con torre" | El horno en torre |
| "cocina con nevera y horno de torre", "cocina con nevera, lavavajillas, horno de torre y tomas" | Con nevera y el horno en torre, y lo demás de la frase |
| "cocina con horno", "cocina con horno bajo" | El horno bajo el mesón, en su mueble, como siempre |
| "cocina sin torre", "cocina con horno sin torre" | Sin torre. Con "horno", bajo el mesón |
| "cocina con torre de microondas", "cocina con torre de lavadora", "cocina con nevera en torre" | Sin horno: esa torre no es la del horno. La respuesta dice que lo demás va aparte |

Lo demás de la orden se lee igual con la torre que sin ella: los otros aparatos, sus anchos, la punta y el alto de la nevera, el arranque, el largo, "sin altos", las tomas y el puente.

**Cómo es.** Tres cajas de 60 cm de ancho y 60 de fondo, apiladas, unidas con minifix como el resto de la cocina. Cajas pequeñas: se arman y se suben fácil.

| Caja | Del piso | Alto | Cómo es |
| --- | --- | --- | --- |
| "Torre · bajo" | 0 | 720 | Zócalo de 100, 2 puertas y 1 repisa. Junto a la nevera, una sola puerta que abre hacia el otro lado |
| "Torre · horno" | 720 | 660 | Abierta y sin repisas: lleva el horno, de 564 de ancho, a 738 mm del piso |
| "Torre · alto" | 1380 | 820 | 2 puertas y 1 repisa, o una sola junto a la nevera. Llega a la tapa de los altos, a 2200 mm |

La caja de arriba solo va si la cocina lleva altos y caben en el cuarto. Sin ella, la torre termina en 1380: con "sin altos", o en un cuarto de menos de 2,2 m de alto. En la respuesta la torre sale una vez, "Torre de horno 600 (con Horno)", y en la cuenta como "1 torre".

**Dónde va.**

1. Junto a la nevera nueva, del lado de la fila: nevera en la punta, luego la torre, luego los muebles. Así los altos quedan juntos. Entre la nevera y la torre no hacen falta los 30 cm de la estufa: el horno va aislado en su caja.
2. Sin nevera nueva, en la punta de la fila más lejana del lavaplatos. Sin lavaplatos, a la derecha.
3. La punta tiene que estar libre a toda la altura de la torre: sin ventana, puerta, paso, columna ni otro mueble. No va delante de un punto de agua, desagüe o gas, ni tapa una toma o un interruptor. Una toma detrás del horno sí sirve: es la suya. Y no puede dejar sin sitio al módulo del lavaplatos ni al de la estufa.
4. Si esa punta no sirve, prueba la otra y lo cuenta: "Torre de horno: a la izquierda, estorba una ventana, una puerta u otro mueble. Va a la derecha."

Para la fila es un hueco alto, como la nevera: el mesón no pasa por ella, encima no va alto y los muebles la rodean. No sobresale del frente de los bajos: el bajo vecino conserva sus dos puertas. El alto vecino sí lleva una sola puerta que abre hacia el otro lado, y una nota lo dice. El puente de la nevera también, si mide 60 cm o menos.

**Lo demás.**

- Con punto de gas, el módulo de la estufa sale como siempre, sobre el gas. El horno ya no va a su lado.
- Sin punto de gas, la torre no es la zona de cocción. Una nota lo dice: "Torre de horno: no hay punto de gas, así que la estufa es eléctrica o de inducción. Va sobre cualquier bajo de 600 o más: la cocina no le marca sitio." Si la fila no dejó ningún bajo de 600 o más, fuera del lavaplatos, la nota no lo promete: "En esta cocina no queda un bajo de 600 o más para ella. Para darle sitio, deshaz y pide la cocina más larga, o "con horno", sin torre: la estufa va sobre el mueble del horno."
- Otra nota recuerda el recorte y el anclaje: "Torre de horno: al fondo de la caja del horno se le hace un recorte para el enchufe y la ventilación. La torre se fija al muro para que no se vuelque."
- Con tomas, la del horno va detrás de él, a 1000 mm del piso, en el eje de la torre. No cuenta como tapada.
- Las cajas entran al despiece y al precio como cualquier mueble, y un "deshacer" se lleva la torre con el resto de la cocina.

**Un ejemplo.** En un muro de 4 m, con "punto de lavaplatos a 1,6 m de la izquierda" y "punto de gas a 3,2 m de la izquierda", "cocina con nevera y horno de torre" responde:

> Cocina de 4000 mm en el muro norte, desde 0 mm de la izquierda: 4 bajo(s) con mesón corrido, 2 electrodoméstico(s), 1 torre y 5 alto(s). De izquierda a derecha: Nevera 700 · Torre de horno 600 (con Horno) · Bajo lavaplatos 800 · Cajonera de cocina 750 · Bajo estufa 600 · Bajo 1 500. Altos: Puente nevera 750 · Alto 1 600 · Alto 2 475 · Alto 3 475 · Alto 4 500.

La torre queda de 750 a 1350, con el horno de 768 a 1332. El puente va sobre la nevera, de 0 a 750, y los altos empiezan donde termina la torre.

**Cuando no cabe** no se coloca y la cocina sale como sin horno. No se cambia a horno bajo por su cuenta: el motivo dice por qué en cada punta y cómo pedir el horno bajo. Por ejemplo: "Horno de torre: sin colocar. En las dos puntas, estorba una ventana, una puerta u otro mueble. Si te sirve el horno bajo el mesón, deshaz y pide la cocina "con horno", sin torre." En un muro corto: "Horno de torre: sin colocar. La torre pide 600 mm y un mueble de 300 a su lado, y junto a la nevera quedan 550 mm." En un cuarto bajo: "Horno de torre: sin colocar. La torre mide 1380 mm de alto y el cuarto 1300." Todos terminan con la misma pista del horno bajo.

### Mueble puente sobre la nevera

Una cocina con altos cierra también el muro sobre la nevera, con un mueble que se llama "Puente nevera". Sale sin pedirlo, uno por cada nevera de la fila: la que coloca la cocina y las que ya estaban en ese muro, dentro de la fila o pegadas a una de sus puntas.

| Escribes | Sale |
| --- | --- |
| "cocina con nevera" | Con puente |
| "cocina con nevera y puente", "cocina con nevera y mueble puente" | Con puente: es lo mismo que no decirlo |
| "cocina con nevera sin puente", "cocina con nevera, sin mueble puente", "cocina con nevera pero sin el puente", "cocina con nevera, no pongas puente" | Sin puente |
| "cocina con nevera sin puentes", "cocina con nevera, ningún puente", "cocina con nevera excepto el puente", "cocina con nevera menos el puente", "cocina con nevera, olvida el puente", "cocina con nevera, que no tenga puente", "cocina con nevera, el puente no lo quiero" | Sin puente |
| "cocina con nevera sin puente a la derecha" | La nevera a la derecha y sin puente: el puente no tiene punta propia, y la que se dice después de él es la de la nevera |
| "cocina con nevera de 185 cm de alto", "cocina con nevera de 1,85 m de alto", "cocina con nevera de 180 cm de altura" | La nevera de ese alto, y el puente acomodado a ella |
| "cocina con nevera de 80 cm y 190 cm de alto" | La nevera de 80 cm de ancho y 190 de alto. Con 190 el puente ya no cabe, y la respuesta lo dice |
| "cocina con nevera sin altos" | Sin altos no hay puente |

Las palabras del puente y las del alto no cambian nada más de la orden: los aparatos, sus anchos, la punta de la nevera, el arranque, el largo, "sin altos" y las tomas se leen igual con ellas que sin ellas. Después de "cocina", "mueble puente" es este mueble, no un mueble suelto. Su tamaño no se escoge: sale de la nevera. Lo que venga justo después de "puente" tampoco se le pega a la nevera: en "cocina con nevera y puente de 40 cm" el 40 no es el ancho de ella. Una punta sí: va sobre la nevera, así que "cocina con nevera sin puente a la derecha" pone la nevera a la derecha. Fuera de una orden de cocina, "puente" no significa nada.

Medidas:

| Medida | Cuánto |
| --- | --- |
| Base | 50 mm por encima de la nevera, para que ventile |
| Tapa | A la altura de la tapa de los altos: 2200 mm del piso |
| Alto | Lo que quede entre las dos, de 300 mm en adelante. Con la nevera de 1750 son 400 mm, a 1800 del piso |
| Fondo | 350 mm, el de los altos |
| Ancho | Sobre la nevera que coloca la cocina, todo su hueco: el ancho de ella más los 25 mm de aire de cada lado, para que empate con el alto vecino. Sobre una nevera que ya estaba, el ancho de ella |
| Puertas | Una hasta 500 mm de ancho y dos si es más ancho. Sin repisas. Sobre una nevera de más de 1,2 m de ancho lleva divisiones y dos puertas por cuerpo, para que ninguna puerta pase de 600 |

En el ejemplo de arriba, con la nevera de 25 a 725 mm, el puente va de 0 a 750, a 1800 mm del piso, y mide 400 de alto y 350 de fondo, con 2 puertas.

**No mueve nada.** Con puente y sin él, los demás muebles, los aparatos, las tomas y las notas son los mismos. Los altos conservan su nombre y su número: el puente no gasta número.

**En la respuesta** cuenta entre los altos y sale en su lista, en su sitio de izquierda a derecha. Y trae una nota con la altura a la que quedó: "Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre la nevera. Mide la tuya antes de cortar: si es más alta, deshaz y pide la cocina con "nevera de 185 cm de alto" o "sin puente"." Si dijiste el alto, la nota lo repite: "Puente nevera: queda a 1900 mm del piso, con 50 mm de aire sobre la nevera de 1850 mm. Mide la tuya antes de cortar." Sobre una nevera que ya estaba dice solo la altura, con el nombre de ella: "Puente nevera: queda a 1800 mm del piso, con 50 mm de aire sobre Nevera." Si el puente es el único alto que cupo, por ejemplo bajo una ventana larga, la nota "No quedó tramo libre para muebles altos…" de siempre habla del resto del muro, y el puente lo aclara: "Puente nevera: es el único alto. En el resto del muro no cupieron otros."

**Cuándo no se pone.** La cocina sale igual, sin él, y una nota dice por qué:

| No se pone si | La nota dice |
| --- | --- |
| Sobre la nevera quedan menos de 300 mm: pasa con una nevera de más de 1850 mm de alto | "Puente nevera: sin poner. La nevera llega a 1900 mm del piso y encima no quedan los 300 mm que pide el mueble." |
| En esa franja del muro hay una ventana, una puerta o un paso. También cuenta la puerta de un muro vecino pegada a la esquina | "Puente nevera: sin poner. Sobre la nevera, taparía una ventana." |
| Ahí hay una columna u otro mueble, como una repisa que ya estaba | "Puente nevera: sin poner. Sobre Nevera, ya hay otro mueble." |
| Taparía una toma, un interruptor o un punto de datos, con los mismos márgenes del aviso `point-covered`: 40 mm a los lados y 60 arriba y abajo | "Puente nevera: sin poner. Sobre la nevera, taparía toma de tv." |
| Encerraría un punto de gas tras sus puertas, quedaría frente a la puerta de otro muro o frente a otro electrodoméstico, o dejaría un paso muy angosto | "Puente nevera: sin poner. Sobre Nevera, encerraría un punto de gas." |

- Sin altos no hay puente y no hace falta decirlo: ni con "sin altos", ni en un cuarto de menos de 2,2 m de alto, donde los altos no caben.
- Una nevera que ya estaba y no pasa de 1,2 m de alto no lleva puente. Si quedó dentro de la fila, sobre ella van los altos de siempre.
- Una nevera que ya estaba lejos de la fila, sin tocarla, tampoco.

**Es un mueble como los demás.** Entra al despiece y al precio. Se selecciona, se cambia y se quita como cualquier alto, y el "deshacer" de la cocina se lo lleva.

**Avisos.** No nace tapando una ventana, una puerta o un punto del muro, ni metido en una columna o en otro mueble. Como cualquier alto, sí puede traer dos avisos. Uno es `drill-band`: se cuelga sobre la vertical de la toma de la nevera, y por ahí sube la tubería. El otro es `motion-collision`: cuando la nevera va en la esquina del cuarto, el puente llega hasta el muro vecino y la puerta de ese lado no abre del todo, igual que la de cualquier módulo en esa punta.

### Tomas de la cocina

La cocina solo pone tomas si se le piden. Se piden después de la palabra "cocina", con "con" o con "y" delante:

| Escribes | Tomas |
| --- | --- |
| "cocina con tomas", "cocina con sus tomas", "cocina con enchufes", "cocina con tomacorrientes", "cocina con puntos eléctricos" | Sí |
| "cocina con nevera y tomas", "cocina con nevera, lavavajillas, horno y tomas", "cocina de 3 m con tomas sin altos", "cocina con nevera y las tomas que necesite" | Sí |
| "cocina que tenga tomas", "cocina con nevera y también tomas", "cocina con nevera, no olvides las tomas" | Sí |
| "cocina con 2 tomas", "cocina con varias tomas", "cocina con suficientes enchufes" | Sí. La cantidad no se escoge: la pone la regla, y la respuesta lo dice |
| "cocina", "cocina con nevera" | No |
| "cocina sin tomas", "cocina con nevera, no pongas tomas", "cocina con nevera pero sin enchufes" | No |
| "cocina con nevera y tomas no", "cocina con nevera y las tomas después", "cocina con nevera y las tomas las pongo yo" | No. El "no" niega las tomas, no la nevera |
| "cocina, toma todo el muro" | No: ahí "toma" es un verbo |
| "cocina con su toma", "cocina con horno y su toma", "cocina, tomas incluidas" | No, pero la respuesta termina con la frase que enseña cómo pedirlas |

Las palabras de tomas no cambian nada más de la orden. Los muebles y los aparatos salen iguales con ellas que sin ellas: las tomas no mueven nada. Lo que las describe tampoco se le pega a otra cosa: en "cocina con tomas de 110" el 110 no es el largo de la cocina, y en "cocina con nevera y tomas de 220" o "cocina con nevera y tomas a la derecha" no es el ancho ni la punta de la nevera. Una medida con su unidad, justo después de "cocina con tomas", sí es el largo: "cocina con tomas de 3 m" mide 3 m.

La frase de ayuda es: "Para que la cocina ponga las tomas, deshaz y pídela otra vez con "y tomas" al final." Sale cuando a un aparato nuevo le falta una toma, o cuando la orden nombró tomas y no se leyeron como pedido. Dice "deshaz" porque la cocina ya está armada cuando se lee.

Todas son tomas con protección GFCI. Salen de dos clases.

**Una detrás de cada aparato nuevo que la pide.** Son la nevera, el lavavajillas y el horno. La estufa de piso solo pide gas. La estufa eléctrica que va sobre el mueble del horno no recibe toma: lleva su propio circuito.

| Toma | Altura | Dónde |
| --- | --- | --- |
| Toma · nevera | 1200 mm | Detrás de la nevera, en su eje |
| Toma · lavavajillas | 300 mm | Detrás del lavavajillas, en su eje |
| Toma · horno | 300 mm | Detrás del horno, dentro de "Bajo horno" |
| Toma · horno, en torre | 1000 mm | Detrás del horno, en el eje de la torre |

- Si el aparato ya tiene una toma a un metro o menos, no se le pone otra.
- Los aparatos que ya estaban en el muro no reciben toma: solo los que coloca la cocina.
- No queda a menos de 50 cm de un punto de gas que esté a una altura parecida. Si en el eje no cumple, se corre dentro del ancho del aparato, sin acercarse a menos de 60 mm de sus bordes, y la respuesta lo dice. Si ni así cumple, no se pone: "Toma · horno: sin poner. Detrás de Horno quedaría a menos de 50 cm del punto de gas."
- No cae encima de otro punto del muro. Si en el eje ya hay uno a menos de 100 mm, a lo largo y en altura, se corre 150 mm a un lado de ese punto, dentro del ancho del aparato: "Toma · lavavajillas: va 150 mm a la izquierda del eje de Lavavajillas, porque ahí ya está Punto de datos."

**Las del mesón**, a 1100 mm del piso, con el nombre "Toma · mesón".

1. De cada tramo de mesón se quita lo que no sirve: el módulo del lavaplatos, el de la estufa, cualquier estufa de piso y el mueble del horno cuando la estufa eléctrica va encima de él; 50 cm a cada lado de un punto de gas; las ventanas que llegan a esa altura, con 40 mm de margen, igual que una puerta, un paso o una columna; un mueble que ya estaba contra ese muro a esa altura, como una repisa colgada a 1 m, también con 40 mm de margen; y los 50 mm de cada extremo del muro.
2. En cada zona que queda, si mide 30 cm o más, va una toma cada 1,2 m: se parte la zona en partes iguales y va una en el centro de cada parte. Así ningún punto queda a más de 60 cm de una.
3. Si a la zona le toca una sola y ahí cae la toma nueva de un aparato, la del mesón va en esa misma vertical: un solo tubo sirve a las dos.
4. No repite lo que ya hay: si en ese muro ya hay una toma entre 950 y 1450 mm de altura, a menos de 60 cm del sitio calculado, esa sobra.
5. No cae encima de otro punto. Si en el sitio ya hay un interruptor, un punto de datos o un punto de agua a menos de 100 mm, a lo largo y en altura, la toma va 150 mm a un lado de ese punto, sin salir de su parte de la zona ni repetir una toma que ya esté, y la respuesta lo dice: "Toma · mesón: la de 3650 mm va corrida a un lado, porque en su sitio ya está Interruptor." Si no queda lado libre, no se pone: "Toma · mesón: 1 sin poner. Ahí ya está Interruptor."

**El ejemplo, con tomas.** En un muro de 4 m: "punto de lavaplatos a 1,2 m de la izquierda", "punto de gas a 2,9 m de la izquierda" y "cocina con nevera, lavavajillas, horno y tomas". Sale la misma fila que sin tomas, y además:

| Toma | A la izquierda | Del piso |
| --- | --- | --- |
| Toma · nevera | 375 | 1200 |
| Toma · lavavajillas | 1975 | 300 |
| Toma · horno | 3500 | 300 |
| Toma · mesón | 1975 | 1100 |
| Toma · mesón | 3500 | 1100 |

El mesón va de 875 a 3800. Le quedan dos zonas: de 1675 a 2400, entre el lavaplatos y los 50 cm del gas, y de 3400 a 3800. Cada una lleva una toma, en la vertical de la del aparato que tiene debajo. La respuesta lo cuenta en una frase, después de los altos:

> Tomas nuevas, con protección GFCI: nevera a 375 mm de la izquierda y 1200 del piso; lavavajillas a 1975 y 300; horno a 3500 y 300; 2 sobre el mesón a 1100 del piso, a 1975 y 3500 mm.

Y ya no dice "Falta por conectar".

Qué más pasa:

- **Se ven y se cambian como cualquier toma.** Salen en la lista bajo su muro, con su franja de no perforar. Se seleccionan, se mueven y se quitan una por una.
- **Entran al precio**, en el grupo eléctrico: la toma, su caja y el estimado de tubería y cable.
- **No perforar.** Si la cocina trae altos, la respuesta recuerda: "Al colgar los altos, no perfores en la vertical de las tomas: por ahí sube la tubería." El aviso `drill-band` marca cada alto que quedó sobre una de esas verticales, también el mueble puente, que queda sobre la de la toma de la nevera. Cuando la toma del mesón va sobre la del aparato, las dos comparten vertical y el alto recibe un solo aviso, que nombra a las dos.
- **La toma del horno no cuenta como tapada.** Queda detrás del horno, dentro de "Bajo horno", y ese mueble ya lleva su recorte al fondo. Una toma detrás de cualquier otro mueble, o un interruptor detrás del horno, sí da el aviso `point-covered`. Si el mueble del aparato va colgado, como un alto con el microondas empotrado, la toma tampoco cuenta como tapada, pero sigue el aviso de no perforar en su vertical.
- **La que no se puede poner no detiene la cocina.** Se omite y una nota dice cuál y por qué. Si por eso a un aparato le sigue faltando la toma, sale en "Falta por conectar".
- **Si no sale ninguna**, lo dice. "No puse tomas nuevas: las que ya están en el muro alcanzan." sale solo cuando el mesón ya tiene las suyas. Si sobre el mesón no quedó sitio libre, dice eso, y si además los aparatos ya tenían toma: "No puse tomas nuevas: los aparatos ya tienen una a menos de un metro y sobre el mesón no quedó sitio libre."
- **Nada a medias.** Si algo falla al colocar, no quedan muebles, aparatos ni tomas.

### Cocina en L

Con un muro seleccionado, "cocina en L" arma la cocina en dos muros que se encuentran en una esquina. El muro seleccionado es el **principal**; el vecino, el **de giro**.

| Escribes | Sale |
| --- | --- |
| "cocina en L", "cocina en ele", "cocina en forma de L", "cocina esquinera" | La L hacia el lado de siempre: el muro vecino con más tramo libre desde la esquina; si empatan, la derecha |
| "cocina en L hacia la derecha", "cocina en L a la izquierda", "cocina en L girando a la derecha" | La L hacia ese lado, mirando el muro desde dentro del cuarto |
| "cocina en L hacia el oeste", "cocina en L girando al muro este" | La L hacia ese muro, si es vecino del seleccionado. Si no lo es, la respuesta dice cuáles son |
| "cocina en L de 3 m y 2 m", "cocina en L de 3 x 2 m", "cocina en L de 3 m y de 2 m", "cocina en L de 3 m de largo y 2 m" | 3 m en el muro seleccionado y 2 m en el de giro, contando la esquina en los dos |
| "cocina en L con nevera, lavavajillas y tomas", "cocina en L sin altos" | La L con lo de siempre: aparatos, tomas, puente, torre, "sin altos" |
| "cocina", "cocina con nevera", "cocina de 3 m" | En línea, como siempre |

"L" va en mayúscula o en minúscula. El lado y los largos van justo después de "en L", en cualquier orden: "cocina en L a la izquierda de 3 m y 2 m". "en L" también puede ir más adelante: "cocina de 3 m en L" pide 3 m en el muro seleccionado, y "cocina con nevera en L" es la L con nevera. "de 60 cm de fondo" o "de 2 m de alto" no son largos, como en la cocina en línea. Lo demás se lee igual que en la cocina en línea. Con la habitación o un mueble seleccionados, la respuesta pide el muro, como siempre.

Qué lado es cuál. Parado dentro del cuarto, mirando el muro seleccionado: la esquina de la derecha es la que comparte con el muro de su derecha. Desde el muro norte, la derecha es el este y la izquierda el oeste; desde el este, la derecha es el sur; desde el sur, el oeste; desde el oeste, el norte.

**La esquina.** Se resuelve con un esquinero ciego, el más sencillo y barato de armar:

| Mueble | Medidas | Cómo es |
| --- | --- | --- |
| Bajo esquinero | 1000 de ancho, en el muro principal, hasta la esquina | Sus 650 del lado de la esquina quedan ciegos: los tapa el brazo de giro. Una puerta de 350 del lado del cuarto, con la bisagra del lado contrario a la esquina, y una repisa con un refuerzo de canto bajo su frente, para que no se pandee |
| Alto esquinero | 700 de ancho, en el muro principal, hasta la esquina | Sus 400 del lado de la esquina quedan ciegos. Una puerta de 300 con la bisagra del lado contrario a la esquina, y una repisa |

- El brazo de giro arranca sus bajos a 650 de la esquina: los 600 de fondo de los bajos y 50 de holgura. Arranca sus altos a 400: los 350 de fondo y 50 de holgura; pero si en esos 250 de más hay un punto del muro a la altura de los altos (una toma, un interruptor), los altos arrancan a 650, como los bajos, para no taparlo. Esos 50 se tapan con una regleta del mismo tablero, y una nota lo dice.
- El primer mueble del brazo de giro, junto al esquinero, lleva una sola puerta que abre hacia el otro lado. Así ninguna de las dos puertas choca con la otra.
- Si entre la esquina y el primer módulo del brazo de giro no cabe un mueble, el de la estufa llega hasta los 650 con su gas dentro; el del lavaplatos, que tiene puertas, se corre para dejar un mueble de 300 junto al esquinero, si su desagüe sigue a 150 mm o más de cada costado y ese mueble no tapa ningún punto del muro (agua, gas, una toma o un interruptor). Si nada de eso se puede, el hueco es más ancho que 50 y la nota de la regleta dice cuánto.
- **Mesón en dos piezas.** El del muro principal llega hasta la esquina. El del brazo de giro arranca en el canto del primero, a 638 de la esquina (600 de fondo, 18 de puerta y 20 de vuelo), y se une a tope con él. Una nota dice cómo: con herraje de unión de mesón por debajo. El corte a 45° queda para quien lo haga en piedra. Con un mesón por metro, la nota solo dice la unión de la esquina, porque cada muro ya dice sus piezas: en postformado lleva el herraje; en piedra la hace el instalador de la tienda.

En el escenario de referencia, un cuarto de 3000 x 2600 con el desagüe a 1,2 m de la izquierda del muro norte y el gas a 1,2 m de la izquierda del muro este, "cocina en L hacia la derecha" da:

| Muro | Bajos | Altos |
| --- | --- | --- |
| Norte, de 0 a 3000 | Bajo 1 de 0 a 800, Bajo lavaplatos de 800 a 1600 (su desagüe en 1200), Bajo 2 de 1600 a 2000, Bajo esquinero de 2000 a 3000 | Tres altos hasta 2300 y el Alto esquinero de 2300 a 3000 |
| Este, de 650 a 2600 | Bajo estufa de 650 a 1250 (su gas en 1200), Cajonera de cocina de 1250 a 1925, Bajo 3 de 1925 a 2600 | Libre sobre la estufa para la campana; dos altos de 1250 a 2600 |

**Cada brazo** sale con las reglas de la cocina en línea sobre su tramo: el lavaplatos sobre su desagüe y la estufa sobre su gas, estén en el brazo que estén, y respeta ventanas, puertas, columnas y lo que ya esté puesto. Los módulos se numeran de izquierda a derecha en toda la L.

**Largos.** Cada brazo usa su tramo libre desde la esquina, hasta 4 m, contando la esquina. El principal pide al menos 1000, lo que mide el esquinero, y el de giro al menos 950: los 650 y un módulo de 300. Si pides más de lo que hay, la cocina queda del largo que da el tramo y una nota lo dice.

**Aparatos.** Se piden igual que en línea. Cada uno va al brazo donde las reglas de siempre lo acomodan: primero el principal y luego el de giro.

- El horno sin torre y la estufa de piso van primero al brazo que tiene el punto de gas. Así la estufa del gas y el horno quedan juntos.
- La nevera y la torre van siempre en la punta libre de un brazo, nunca en la esquina. La torre va al brazo de la nevera.
- El lavavajillas va junto al lavaplatos, en el brazo que lo tenga.
- Si un aparato no cabe en ningún brazo, sale el motivo de hoy, una vez, en el brazo donde se probó primero.

**Cuándo no se arma.** Es un error, no se coloca nada, y la respuesta dice qué estorba y en qué muro, y que se puede pedir la cocina en línea:

| Si | La respuesta dice |
| --- | --- |
| En la esquina hay una puerta, un paso, una ventana baja, una columna, un mueble o un aparato, en los 1000 del principal o en los 650 del de giro | "No se puede armar la cocina en L: en la esquina del muro norte con el muro este estorba una puerta, en el muro este. Puedes pedir la cocina en línea: escribe "cocina"." |
| El esquinero taparía un punto de agua, desagüe o gas. El de gas cuenta a cualquier altura: arriba lo taparía el alto esquinero | Lo mismo, con el nombre del punto: "… estorba Gas · estufa, en el muro norte. …" |
| La esquina le quita el sitio al módulo del lavaplatos o de la estufa: la cocina en línea sobre ese tramo lo pondría sobre su punto, y el brazo de la L no | "No se puede armar la cocina en L hacia la derecha: la esquina no deja sitio al módulo de la estufa sobre el punto de gas de 1800 mm, en el muro norte. Puedes pedir la cocina en línea: escribe "cocina"." |
| Después de los 650, el brazo de giro no da ni para un módulo de 300 | "No se puede armar la cocina en L hacia la derecha: el muro este no da ni para un módulo de 300 mm después de los 650 de la esquina. Desde ella hay 900 mm libres. Puedes pedir la cocina en línea: escribe "cocina"." |

Si no dices el lado, Handy prueba primero las esquinas que sirven. Una ventana alta en la esquina no estorba a los bajos: la L se arma y solo el alto esquinero no se pone, con una nota.

Nombrar un muro que no es vecino del seleccionado, como "cocina en L hacia el sur" desde el norte, también es un error: "La cocina en L gira hacia un muro vecino del muro norte: el este, a la derecha, o el oeste, a la izquierda."

**Es una cocina como las demás.** El esquinero entra al despiece, al precio, al manual de armado (el refuerzo de la repisa se pega antes de ponerla) y al 3D. Un "deshacer" se lleva los dos brazos y deja seleccionado el muro.

### Isla

Con un muro seleccionado, "cocina con isla" arma la cocina y, frente a ella, una isla de guardado: bajos de cocina en fila, sueltos en el cuarto, paralelos a la fila y con sus puertas y cajones mirando hacia ella. Así se trabaja entre las dos.

| Escribes | Sale |
| --- | --- |
| "cocina con isla", "cocina con una isla", "cocina con isla central", "cocina con nevera e isla", "cocina en L con isla" | La cocina de siempre y la isla con lo de costumbre |
| "cocina con isla de 1,8 m", "cocina con isla de 180 cm" | La isla de ese ancho |
| "cocina con isla y pasillo de 1,1 m", "cocina con isla, pasillo de 110 cm", "cocina con nevera, pasillo de 1,2 m e isla" | Ese pasillo entre los dos mesones, dicho junto a la isla o en otro sitio de la orden |
| "cocina sin isla", "cocina" | Sin isla, como siempre |
| "isla de 180 x 90 x 60 con 4 cajones", "cocina con isla de 180 x 90 x 60" | Un mueble suelto llamado Isla, como siempre: con sus medidas la isla es ese mueble. Las medidas de otra cosa no cuentan: "cocina con nevera de 70 x 180 x 70 e isla" es la cocina con esa nevera y su isla |

El ancho de la isla no es el largo de la cocina, y el pasillo no es ni el largo ni el arranque: "cocina de 3 m con isla de 1,5 m" mide 3 m. Lo demás de la orden (aparatos, tomas, puente, torre, "sin altos", "en L", largos y arranque) sale igual con la isla que sin ella. Con la habitación o un mueble seleccionados, "isla" sigue siendo el mueble suelto de siempre.

**Cómo es.**

- Bajos de cocina, de 900 de alto con el mesón y 600 de fondo, con zócalo, en módulos de 300 a 800 repartidos como los de la fila. Se llaman "Isla 1", "Isla 2"…, de izquierda a derecha mirando el muro de la cocina.
- Uno es cajonera, "Isla · cajonera", con tres cajones: el que queda frente a la estufa, para las ollas; sin estufa, el de en medio.
- Un mesón propio de punta a punta que vuela 20 mm por el frente, como el de la fila y del mismo material. Si es de tablero y pasa de 2,44 m, una nota dice que no sale de un tablero. No lleva calados.
- Su espalda queda vista hacia el cuarto y la cierra el fondo de cada mueble, como en cualquier bajo. Una nota sugiere enchaparla o pintarla.
- Cada mueble de la isla se apoya, de espaldas, en el muro de enfrente, separado de él. Por eso mira hacia la fila.

**Dónde va.**

- **Ancho.** Por defecto, el de la fila de bajos del muro sin la nevera ni la torre, hasta 2400 y al menos 900, en módulos iguales de medidas redondas (múltiplos de 10). Pedido, de 900 a 3000.
- **A lo largo.** Centrada frente a esos bajos. Si ahí no cabe, se corre lo justo para caber y librar lo que estorba, sin salirse del frente de la fila. Si así tampoco, se angosta, y si el ancho era pedido una nota dice qué la angostó: el paso en las puntas ("Con 900 de paso en cada punta, quedó de 2190.") o el frente de la fila ("No se sale del frente de la cocina, que mide 1200: quedó de 1200.").
- **Pasillo de trabajo.** 1000 mm entre el frente del mesón de la fila y el frente del mesón de la isla. Si no cabe, baja hasta 900 y una nota lo dice. Se pide de 900 a 1500; fuera de eso, es un error: "Isla: el pasillo va de 900 a 1500 mm; pediste 800." Si la isla queda frente a algo que sale más que el mesón, como la nevera, el pasillo se mide desde su frente.
- **Paso detrás.** Entre la espalda de la isla y lo primero que haya detrás (el muro de enfrente, un mueble o una columna) quedan 900 o más.
- **Paso en las puntas.** A cada lado de la isla, 900 libres hasta un muro, un mueble o una columna. Una isla pegada no sirve. Ese paso cubre lo hondo de la isla y los 600 del pasillo más cerca de ella, donde barren sus puertas y cajones.
- **Puertas del cuarto.** La isla no queda frente a una puerta o un paso del cuarto: frente a cada uno quedan libres 900, o el ancho de la hoja si es mayor. Tampoco donde barren las puertas y cajones de otros muebles.
- **En la L,** la isla va frente al brazo del muro seleccionado y deja 900 o más hasta el frente del brazo de giro.

En el escenario de referencia, un cuarto de 4000 x 4000 con el desagüe a 1,2 m de la izquierda del muro norte y el gas a 2,9 m, "cocina con nevera e isla" da la fila de siempre (la nevera de 25 a 725 y los bajos de 875 a 4000) y:

| | Cuánto | Por qué |
| --- | --- | --- |
| Ancho | 2190 | Los bajos sin la nevera miden 3125: el tope es 2400. Centrada, a su punta derecha le quedarían 362 hasta el muro este. Con 900 a cada muro caben 2200, que en tres módulos iguales y redondos son 3 x 730 |
| A lo largo | de 910 a 3100 | Se corre a la izquierda lo justo: 900 hasta el muro este |
| Muebles | Isla 1, Isla 2, Isla · cajonera, de 730 | La cajonera queda frente a la estufa, de 2600 a 3200 |
| Frente de su mesón | a 1638 del muro norte | 638 del mesón de la fila (600 de fondo, 18 de puerta y 20 de vuelo) y 1000 de pasillo |
| Espalda | a 2276 del muro norte, 1724 del muro sur | 638 de la isla con su mesón. Sus muebles van en el muro sur, separados 1724 |
| Paso detrás | 1724 | Hasta el muro sur |

**Cuándo no se pone.** No es un error: la cocina se arma igual, sin ella, como cuando un aparato no cabe, y la respuesta dice por qué con sus números:

| Si | La respuesta dice |
| --- | --- |
| El cuarto no da para la fila, un pasillo de 900, la isla y un paso de 900 | "Isla: sin colocar. Desde el muro norte, la cocina, un pasillo de 900, la isla y un paso de 900 detrás piden 3076 mm. El cuarto mide 3000." |
| Frente a la fila no queda un ancho de 900 con 900 en cada punta | "Isla: sin colocar. Pide 900 mm de ancho, con 900 de paso en cada punta, y frente a la cocina caben 700." |
| Una puerta, una columna, un mueble o un aparato no dejan sitio | "Isla: sin colocar. Frente a la cocina estorba Columna. Pide 900 mm de ancho con 900 de paso alrededor, y caben 800." |

Antes de ponerla, Handy la ensaya en una copia del mundo con la cocina puesta: si naciera con un aviso que la cocina sola no tiene, tampoco se pone, y la respuesta dice por qué.

**Es un mueble como los demás.** Entra al despiece, al precio, al manual de armado y al 3D. Un "deshacer" se lleva la cocina y la isla de un golpe.

### Calados del mesón

El mesón lleva dibujados sus calados: el hueco del lavaplatos y el de la estufa de empotrar. Se ven en el 3D, en el despiece, en el plano de corte, en el manual y en Blender, con sus medidas, para marcarlos y cortarlos sin equivocarse.

**Dónde van.**

| Calado | Sobre | Medida de costumbre | Se puede pedir |
| --- | --- | --- | --- |
| Lavaplatos | El módulo del lavaplatos | 760 x 440, para un lavaplatos de sobreponer de 80 x 50. En un módulo más angosto, el ancho del módulo menos 20 a cada lado, nunca menos de 360 | Ancho de 300 a 1000 y fondo de 300 a 550 |
| Estufa de empotrar | El módulo de la estufa, o el mueble del horno cuando es la zona de cocción (sin gas) | 560 x 490, para una cubierta de 60. En un módulo más angosto, la misma regla, nunca menos de 400 | Ancho de 400 a 900 y fondo de 400 a 550 |

- Centrado en su módulo a lo largo, a 50 mm del canto del frente del mesón. Esquinas de radio 10, para que gire la caladora.
- Entre los costados de su módulo, a 50 o más del canto de atrás, de las puntas del mesón y de una unión, y sin montarse con otro calado.
- Junto a una punta del mesón no cabe entero: el de costumbre se angosta para quedar a 50 de ella y la nota lo dice ("Es más angosto que los 760 de costumbre…"). Si así queda por debajo del mínimo, no se dibuja y la nota dice por qué. El pedido no se angosta: si no cabe, es un error.
- Con estufa de piso no hay calado: ahí no hay mesón. La isla no lleva calados.
- Las medidas se cuentan en la pieza: `x` a lo largo desde su punta izquierda (mirándola desde el frente), `y` hacia atrás desde su canto del frente. Así quedan en `Panel.cutouts` y en `CountertopOptions.cutouts` del mueble que lleva el mesón, este con `x` desde su costado izquierdo.

| Escribes | Sale |
| --- | --- |
| "cocina con calado del lavaplatos de 76 x 44", "cocina con lavaplatos de 70 x 45" | El calado del lavaplatos de esas medidas |
| "cocina con calado de la estufa de 56 x 49", "cocina con estufa de empotrar de 52 x 48" | El calado de la estufa de esas medidas |

Sin unidad, las medidas van en centímetros: "76 x 44" son 760 x 440. No se leen como el largo de la cocina ni como el ancho de un aparato. Si no caben, la cocina no se arma y la respuesta lo dice con sus números: "Calado del lavaplatos de 780 x 480: no cabe entre los costados de su mueble. Bajo lavaplatos mide 800 y entre sus costados quedan 764 mm: el calado puede medir hasta 764 de ancho." Fuera de rango: "Calado del lavaplatos: el ancho va de 300 a 1000 mm; pediste 1200."

**Qué dice.** Las dos notas de antes se cambian por una por calado, con su tamaño y su sitio: "Calado del lavaplatos: 760 x 440 mm, a 50 del frente y a 820 de la punta izquierda del mesón. Antes de cortar, confírmalo con la plantilla del lavaplatos." La de la estufa dice que es para una de empotrar y que se confirme con su plantilla.

**Dónde se ve.**

- **Visor:** el mesón se dibuja con los huecos; desde arriba se ve lo que hay debajo.
- **Despiece y plano de corte:** la pieza dice "Calado del lavaplatos 760 x 440, a 50 del frente y a 820 de la izquierda", y el plano dibuja el contorno del hueco a trazos dentro de la pieza.
- **Manual de armado:** antes de fijar el mesón, un paso "Corta el calado del lavaplatos" (o de la estufa, o los dos) con lápiz, escuadra, cinta de enmascarar, taladro con broca de 10 para abrir cada esquina y caladora con hoja para melamina. Se marca con la plantilla del fabricante si la trae, y el canto del corte del lavaplatos se sella con silicona.
- **Blender:** el mesón con calados lleva su propia malla con los huecos (rectos, sin el radio de 10), y las medidas de cada calado en `extras.handy.cutouts`.
- **Precio:** sin mano de obra. Entra un tubo de silicona sanitaria por cada calado de lavaplatos.

### Mesón por metro

El mesón puede ser de un material que se compra por metro lineal y lo corta la tienda.

| Material | Espesor | Fondo máximo | Pieza más larga | Precio de ejemplo |
| --- | --- | --- | --- | --- |
| Postformado | 28 | 650 | 3050 | 38 el metro |
| Granito | 20 | 650 | 3000 | 120 el metro |
| Cuarzo | 20 | 650 | 3000 | 185 el metro |

| Escribes | Sale |
| --- | --- |
| "cocina con mesón de granito", "cocina con meson en granito", "cocina con encimera de cuarzo", "cocina con mesón postformado", "cocina en L con isla y mesón de cuarzo" | La cocina de siempre con ese mesón, también en la L y en la isla |
| "cocina con mesón de melamina", "cocina" | El mesón del mismo tablero, como siempre |
| "cocina con mesones de granito", "cocina con encimeras de cuarzo" | Lo mismo: en plural también se entiende |
| Con un mueble que tiene cubierta seleccionado: "mesón de granito", "cubierta de cuarzo", "mesón de melamina", "cambia el mesón a cuarzo", "pásalo a granito", "vuelve a melamina" | Cambia el material de esa cubierta. En una cocina, el de todos los muebles que comparten ese mesón corrido, y la respuesta lo dice. "vuelo 3 cm", "esquinas redondeadas" y "ponle cubierta" no cambian el material: la cubierta de granito sigue de granito |

**Qué cambia.**

- **No sale del tablero.** No entra al plano de corte ni a la cuenta de tableros, ni lleva tapacanto. En la cotización va su línea por metro: el largo de cada tramo redondeado hacia arriba a 10 cm, sumado por material ("Mesón de granito 20 mm × 4 m"). El despiece trae una sección "Mesón por metro" con cada pieza y sus calados.
- **El alto sigue en 900.** El cuerpo de los bajos baja lo que mide el mesón: 880 con piedra, 872 con postformado. El lavavajillas cabe debajo si mide hasta eso. Al armar la cocina, el mesón no pasa sobre uno más alto: se corta en dos tramos. Al cambiar el material de una cocina ya armada, si el mesón nuevo no cabe sobre lo que va debajo, la orden falla con sus números y nada cambia: "Lavavajillas mide 875 mm de alto y bajo un mesón postformado caben 872 mm. El mesón sigue de melamina." Los altos, el puente y la torre no cambian, ni el sitio de ningún mueble o aparato.
- **Piezas.** Si un tramo pasa de la pieza más larga del material, va en piezas iguales en lo posible, unidas sobre el costado de un mueble y nunca a menos de 50 de un calado. Si ningún costado sirve, la unión se corre; si ni así, el calado que estorba no se dibuja y la nota lo dice. La nota dice las piezas: "El mesón de granito va en 2 piezas, de 2100 y 1900 mm…".
- **Calados.** Se dibujan igual. En piedra los corta la tienda: hay que llevarle la plantilla del lavaplatos y la de la estufa. En postformado se cortan en casa, como en melamina.
- **Armado.** Postformado: tornillos desde abajo, como siempre. Piedra: la pone el instalador de la tienda, sobre silicona y sin tornillos; el paso del calado lo dice en una línea.
- **Lo que dice.** Una frase del mesón: "Mesón de granito 20 mm: 4000 mm en total, en 2 piezas. Se compra por metro y lo corta la tienda."
- **Visor y Blender.** Se pinta gris oscuro el granito, blanco grisáceo el cuarzo y beige el postformado. En Blender lleva su material con su nombre.
- **Precio.** "precio meson de granito 450.000 el metro" lo anota, como cualquier precio.

En el escenario de referencia, el cuarto de 4000 x 3000 con el desagüe a 1,2 m y el gas a 2,9 m del muro norte, "cocina con mesón de granito" da la fila de siempre y:

| | Cuánto | Por qué |
| --- | --- | --- |
| Calado del lavaplatos | 760 x 440, de 820 a 1580 a lo largo del muro y de 148 a 588 desde él | Centrado en su módulo (800 a 1600), a 50 del frente del mesón, que está a 638 del muro |
| Calado de la estufa | 560 x 490, de 2620 a 3180 y de 98 a 588 | Centrado en su módulo (2600 a 3200) |
| Piezas | 2100 y 1900, unidas a 2100 | El mesón mide 4000 y la pieza de granito llega a 3000: la unión cabe de 1000 a 3000. Sobre un costado: 1600, 2100 o 2600. En 1600 y 2600 quedaría a 20 de un calado |
| En cada pieza | El lavaplatos a 820 de la punta de la pieza 1; la estufa a 520 de la de la pieza 2 | |
| Cuerpo de los bajos | 880 | 900 - 20 |
| Cotización | Mesón de granito 20 mm × 4 m = 480 | Un tramo de 4000, a 120 el metro |
| Cambio de precio | De 558,95 a 1031,40: sube 472,45 | Entran 480 del mesón. Salen 1,25 de tapacanto (de 99 a 94 m), 4,50 de la silicona (en piedra la pone el instalador) y 1,80 de los tornillos de la cubierta. La melamina sigue en 7 tableros |

**Límites.** Solo hay estos tres materiales, con su espesor fijo. No hay mesón con canto especial, ni unido a 45°, ni salpicadero de piedra, ni despiece de piedra con plantillas a escala. Calados solo para el lavaplatos de sobreponer y la estufa de empotrar: no para grifería aparte, tomas en el mesón ni lavaplatos bajo cubierta. Una cubierta redondeada va en una sola pieza.

### Límites de la cocina

Es un punto de partida, no un diseño cerrado.

- Cocinas en línea sobre un muro, o en L sobre dos muros con un esquinero ciego, con o sin isla. No hay penínsulas ni cocinas en U.
- La isla es solo de guardado: no lleva lavaplatos, estufa ni tomas, ni barra con voladizo para bancos, ni costados vistos enchapados. Va siempre paralela a la fila del muro seleccionado: no gira ni se pone frente al brazo de giro de la L.
- La isla sale solo al armar la cocina. A una cocina ya armada no se le agrega: deshaz y pídela otra vez con "con isla".
- Si después mueves la cocina o la isla, la otra no se reacomoda: el pasillo y los pasos los revisan los avisos de siempre.
- La esquina de la L es siempre un esquinero ciego: no hay esquinero con carrusel ni con bandejas extraíbles, ni mesón cortado a 45°. El esquinero lleva una sola puerta y una repisa: si se le piden cajones, divisiones u otra puerta, la orden se rechaza y dice por qué.
- En la L, el arranque solo se puede pedir con la esquina a la derecha: "cocina en L a 50 cm de la izquierda" va de ahí hasta la esquina. Con la esquina a la izquierda, se pide el largo.
- En la L, la punta de la nevera no se escoge: va en la punta libre.
- El esquinero no mira si en el muro de giro, a la altura de los altos y pegado a la esquina, hay una ventana: el alto que llega a la esquina la puede tapar, como en la cocina en línea.
- La torre solo lleva el horno: no hay torre con microondas, ni de una sola pieza con costados enteros, ni cajones bajo el horno.
- La torre va siempre en una punta de la fila. Si no cabe en ninguna, el horno no se coloca: no pasa solo a horno bajo.
- Junto a la nevera, la caja de abajo y la de arriba llevan una sola puerta que abre hacia el otro lado, para que abra entera. En la punta contra el muro, sin nevera, llevan dos y la del lado del muro puede rozar; el aviso lo dice, como en cualquier módulo de esa punta.
- El puente de una nevera de más de 55 cm mide más de 60 cm y lleva dos puertas: la del lado de la torre no abre del todo, porque la caja de arriba sale más que él. El aviso lo dice.
- La torre de otra cosa se reconoce por lo que guarda: lavadora, secadora, lavado, microondas, despensa, despensera, alacena, escobero, nevera, congelador, vinoteca, cafetera o lavavajillas. Una "torre" de otro nombre se lee como la del horno.
- Sin punto de gas, la zona de cocción solo sale pidiendo el horno. "cocina con estufa de inducción" a secas no la marca: la respuesta dice cómo pedirla.
- La estufa eléctrica no se dibuja ni se cotiza. La cocina deja su mueble, el hueco de la campana y su calado; no pone su toma ni su circuito, y la campana tampoco.
- El horno sin punto de gas pide 30 cm hasta el lavaplatos y hasta la nevera. En un muro corto puede quedar sin colocar, y la nevera no cambia de punta para hacerle sitio.
- Solo cuenta el punto de gas que queda dentro de la fila. Si tu estufa es de gas, pon primero el punto: "punto de gas a 1 m de la derecha".
- El horno se aleja 300 mm del módulo del lavaplatos, no de un punto de agua suelto. Si hay otro sitio no queda delante de un punto de agua o de desagüe; si no lo hay, queda delante y la nota lo dice.
- Sin punto de gas, el sitio de la zona de cocción sale de las reglas de lado, no de lo que hay arriba: puede quedar bajo una ventana. Entonces ahí no va campana de pared, aunque la nota diga que quedó libre para ella.
- El horno no mira si el muro de enfrente queda a menos de 800 mm de su puerta: en un cuarto angosto el aviso de espacio al frente sale igual.
- "estufa … con horno" es una estufa de piso: "cocina con estufa eléctrica con horno" la lee así y pide un punto de gas. Para una cocina eléctrica di "cocina con horno y estufa eléctrica" o "cocina con estufa eléctrica y horno".
- El lavavajillas va en la punta solo con su costado de remate, y solo si en ningún lado cabe con un mueble al otro lado. En un muro corto todavía puede quedar sin colocar: si después de él no quedan 18 mm, si lo siguiente es una estufa de piso, una lavadora, una secadora u otro aparato bajo, o si el costado quedaría frente a una puerta del muro vecino, tapando algo o montado en otro mueble.
- El costado de remate es solo para el lavavajillas en la punta, o junto a una nevera o a la torre. Las demás puntas, los costados junto a otros aparatos y los costados vistos de los altos siguen sin hacerse.
- Para quitar el puente hay que nombrarlo: "sin puente". "cocina con nevera, sin mueble encima" se lee como un mueble suelto y no arma la cocina.
- El mueble puente es un alto a la medida de la nevera. No lleva costados hasta el piso ni puertas que abran hacia arriba, y no envuelve el fondo de la nevera.
- La altura del puente sale del alto de la nevera: 1750 mm si no dices otro. Mide la tuya antes de mandar a cortar.
- El puente solo sale al armar la cocina. A una cocina ya armada no se le agrega: deshaz y pídela otra vez, o pon un mueble suelto con un clic en el muro: "alacena de 75 x 40 x 35 pegada a la izquierda a 1,8 m del piso con 2 puertas".
- Si la nevera va en la esquina, la puerta del puente de ese lado no abre del todo contra el muro vecino, y el aviso lo dice. Pasa igual con cualquier módulo en esa punta.
- Las tomas solo salen al armar la cocina, y solo si se piden. A una cocina ya armada no se le agregan: deshaz y pídela otra vez con "y tomas", o ponlas a mano en el muro.
- La cocina no pone interruptores ni luces, ni la toma de la campana. No arma circuitos ni calcula cargas. Tampoco crea puntos de agua ni de gas.
- Bajo una ventana que llega a 1100 mm, o detrás de un mueble colgado a esa altura, no van tomas de mesón: ese tramo se queda sin ellas y la respuesta no lo dice aparte.
- La cantidad de tomas no se escoge. "cocina con 2 tomas" pone las que da la regla, y la respuesta lo dice.
- "toma" en singular no pide las tomas, porque puede ser el verbo. "cocina con su toma" sale sin tomas y con la frase que enseña cómo pedirlas.
- Las tomas son alturas y distancias de práctica común, no una revisión de norma. La instalación la define y la valida un electricista.
- La cocina no queda como un objeto: si después mueves o cambias un aparato, la fila no se reacomoda. Para agregarle un aparato a una cocina ya armada, deshaz y pídela otra vez, o cambia un módulo con "cámbialo por un lavavajillas".
- Solo se ancla desde la izquierda: "cocina a 20 cm de la derecha" no la mueve.
- Los calados salen solo al armar la cocina, sobre los módulos del lavaplatos y de la estufa. Si después cambias un módulo, el calado no se reacomoda; si cambias las medidas del que lleva el mesón y un calado ya no cabe en él, se quita, y la respuesta lo dice: "Bajo 1: ancho 900 mm (antes 800). Quité el calado del lavaplatos: ya no cabe en el mesón."
- En melamina, el mesón de más de 2,44 m sigue en una sola pieza con su nota: la unión no se dibuja. En los mesones por metro sí.

## Electrodomésticos

Son volúmenes de referencia: ocupan su sitio en la casa con las medidas de costumbre, pero no se fabrican, así que no entran al despiece, al armado ni al precio.

Con un muro seleccionado: "nevera a 10 cm de la derecha", "lavadora", "estufa de 76 x 90 x 60", "lavavajillas", "horno", "microondas", "secadora". Con un mueble seleccionado: "cámbialo por un lavavajillas" o "pon una nevera aquí" lo reemplaza en el mismo sitio y dice cuánto hueco sobra o falta.

Para que la cocina les guarde el sitio al armarse: "cocina con nevera y lavavajillas". Está explicado arriba, en "Cocina con electrodomésticos".

| Aparato | Medidas (ancho x alto x fondo) | Necesita cerca | Libre al frente |
| --- | --- | --- | --- |
| Nevera | 700 x 1750 x 700 | toma | 900 |
| Estufa de piso | 600 x 900 x 600 | gas | 800 |
| Lavadora | 600 x 850 x 600 | agua, desagüe, toma | 700 |
| Lavavajillas | 600 x 850 x 600 | agua, desagüe, toma | 900 |
| Horno | 600 x 600 x 550 | toma | 800 |
| Microondas | 500 x 300 x 400 | toma | — |
| Secadora | 600 x 850 x 600 | toma | 700 |

Las medidas se cambian por las del aparato real: "ancho 76 cm", "alto 180 cm".

Avisos:

- `missing-connection`: le falta alguna conexión a menos de un metro. Dice cuál y cómo pedirla.
- `front-clearance`: frente al aparato queda menos espacio del que necesita para abrirse y usarse, sea por el muro de enfrente, una columna u otro mueble.
- Que una toma o un punto de agua quede detrás de su propio aparato no es un aviso: es lo esperado.

Diferencia de palabras: "lavadora" es el aparato, "punto de lavadora" son su agua y su desagüe, y "toma para la lavadora" es una toma eléctrica. Lo mismo con "estufa" y "punto de estufa".

Dos reglas que nacieron con la cocina y valen para cualquier mueble:

- **Lado de las bisagras.** Un mueble de una sola puerta lleva las bisagras a la izquierda; con `hingeSide: "right"` van a la derecha y la puerta abre hacia el otro lado. Lo pone la cocina sola, o la IA con `world_place_cabinet`. Todavía no hay una orden escrita para cambiarlo.
- **Empotrado.** Un aparato metido en un mueble abierto y vacío (sin puertas, cajones, repisas ni divisiones), entre sus costados, su piso y su techo, no cuenta como solape (`items-overlap`). Así va el horno dentro de "Bajo horno".

Límites: son cajas, sin puertas que abran ni modelos de marca. La cocina por módulos reserva sitio para nevera, lavavajillas, horno y estufa de piso; lavadora, secadora y microondas se ponen aparte. No se revisa ventilación ni distancias a materiales combustibles.
