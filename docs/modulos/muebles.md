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

Límites: el radio va de 10 mm a la mitad del lado corto. Solo se redondean cubiertas horizontales, y las cuatro esquinas llevan el mismo radio. La cubierta es del mismo tablero del mueble; un mesón de otro material se cotiza aparte. No hay frentes ni costados curvos, ni formas libres: eso pide tablero flexible y molde, que es trabajo de taller.

## Cocina por módulos

Con un muro seleccionado, "cocina" arma de una vez una cocina lineal sobre el tramo libre: bajos de 90 x 60 con un mesón corrido y zócalo, y altos de 70 x 35 a 1,5 m del piso. Variantes: "cocina de 2,4 m", "cocina a 20 cm de la izquierda", "cocina sin altos".

Cómo decide:

1. **Usa lo que ya hay en el muro.** El módulo del lavaplatos (80 cm, de puertas y sin repisa) se centra sobre su desagüe. El de la estufa (60 cm, abierto para que la válvula quede a la mano) se centra sobre el punto de gas. Por eso conviene poner primero "punto de lavaplatos" y "punto de gas".
2. **Llena el resto** con módulos iguales de hasta 80 cm: más ancho, la repisa se pandea. Junto a la estufa va una cajonera para ollas y cubiertos; lo demás, puertas.
3. **Un solo mesón.** Lo lleva el primer módulo y cubre toda la fila; los demás van debajo, con el cuerpo 18 mm más bajo. Si mide más de 2,44 m, avisa: no sale de un tablero, y se hace en dos tramos o se compra postformado o en piedra.
4. **Altos** donde el muro está libre a esa altura: saltan las ventanas y dejan libre sobre la estufa para la campana.
5. **Remates.** Un hueco de menos de 30 cm se deja para una regleta, y lo dice.

Queda seleccionado el primer módulo. Cada módulo es un mueble normal: se ensancha, se le cambian puertas por cajones, se mueve o se quita como cualquier otro, y un "deshacer" quita la cocina entera.

Es un punto de partida, no un diseño cerrado. Límites: solo cocinas en línea sobre un muro, sin esquinas en L ni islas automáticas; no hay módulos para nevera, horno de torre ni lavavajillas; los calados del mesón para lavaplatos y estufa se anotan pero no se dibujan; el mesón se cotiza como tablero.

## Electrodomésticos

Son volúmenes de referencia: ocupan su sitio en la casa con las medidas de costumbre, pero no se fabrican, así que no entran al despiece, al armado ni al precio.

Con un muro seleccionado: "nevera a 10 cm de la derecha", "lavadora", "estufa de 76 x 90 x 60", "lavavajillas", "horno", "microondas", "secadora". Con un mueble seleccionado: "cámbialo por un lavavajillas" o "pon una nevera aquí" lo reemplaza en el mismo sitio y dice cuánto hueco sobra o falta.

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

Límites: son cajas, sin puertas que abran ni modelos de marca. La cocina por módulos todavía no reserva sitio para ellos. No se revisa ventilación ni distancias a materiales combustibles.
