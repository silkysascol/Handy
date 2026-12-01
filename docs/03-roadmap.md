# Roadmap

> **Fase actual: herramienta personal.** Handy se construye para los trabajos de su autor y se prueba en ellos. El orden de abajo es una propuesta; lo que manda es el siguiente proyecto real. Todo lo comercial (planes, afiliados, plantilla física, leads) está **aparcado** hasta haber terminado varios proyectos propios con Handy; el análisis queda guardado en `docs/investigacion/council-presupuesto-y-monetizacion.md`.

Fases cortas, cada una entrega algo usable. Las fechas son orientativas.

## M0 · Fundaciones (hecho)

- [x] Monorepo pnpm, CI, licencia MIT.
- [x] `@handy/core`: modelo en mm, generador de gabinete, lista de corte, reglas básicas, cotización con catálogo JSON.
- [x] CLI y servidor MCP con `design_cabinet`, `cutlist`, `search_prices`, `check_collisions` y las herramientas `world_*`.
- [x] `MotionSpec` en piezas móviles y comprobador de colisiones nivel 1 (cajas envolventes, obstáculos externos).
- [x] Documentos de visión, arquitectura y módulos.

> Reordenado el 2026-11-07 tras el council con la visión correcta (ver `docs/investigacion/council-presupuesto-y-monetizacion.md`): Handy es para quien lo hace él mismo. El primer producto es un solo flujo completo, "mi primer closet", validado con personas reales antes de ampliar a cocina, pisos e IA de presupuesto.

## M1 · "Mi casa en Handy": el mundo primero

El centro de Handy es el duplicado virtual de los espacios del autor, sobre el que él y su IA planifican. Primera versión hecha; lo que sigue se decide con el uso real.

- [x] Modelo del mundo (`*.world.json`): habitaciones rectangulares con grosor por muro, puertas, ventanas y pasos; gabinetes colocados contra un muro, apoyados o colgados.
- [x] Consultas para la IA: descripción del mundo en texto, tramos libres por muro según la altura del mueble.
- [x] Revisión del mundo: solapes, puertas y ventanas tapadas, colisiones al abrir contra muros y muebles vecinos, reglas de cada mueble.
- [x] Cotización consolidada de todos los muebles del mundo.
- [x] Exportación glTF para Blender (validada con el validador de Khronos): jerarquía por habitación, muro y pieza; medidas en `extras`.
- [x] Herramientas MCP `world_*` para que la IA cree, consulte, coloque, revise, cotice y exporte.
- [x] Intérprete de órdenes en español acotado a la selección (`runCommand`) y funciones para modificar habitaciones, aberturas y muebles con validación.
- [x] Visor web: clic para seleccionar muro, abertura, mueble o habitación; barra de órdenes; precio en la esquina; avisos; deshacer; importar y exportar; tema claro y oscuro; actualización en vivo cuando la IA cambia el mundo.
- [x] Pruebas de navegador en el repo (`pnpm e2e`): 55 casos de extremo a extremo con servidor y mundo temporales. `pnpm check` corre todo.
- [x] Plano de corte real: piezas acomodadas en tableros con ancho de disco, refilado y veta; despiece imprimible y CSV para la tienda (botón Despiece, `world_cutplan`). La cotización usa esos tableros, no un porcentaje.
- [x] Pisos: baldosas dibujadas en la habitación, piezas enteras y cortes, cajas según la tienda, pega por formato y material, boquilla, guardaescobas; sumado al precio del mundo (`world_floor_plan`).
- [x] Más muebles con el mismo generador: divisiones verticales (cuerpos iguales), cajones con correderas (frente visible o interiores tras puertas), barra de colgar con maletero, puertas de 2 por cuerpo. Con eso salen closets, cajoneras y bibliotecas con divisiones. Reglas nuevas: barra larga, closet poco profundo, cajón ancho.
- [x] Estructuras de tubo cuadrado: mesa y estantería con tablero opcional, soldadas o atornilladas; despiece lineal de barras de 6 m, peso, consumibles y precio; sección de perfiles en el despiece imprimible (`world_place_frame`).
- [x] Cotas sobre la vista (ancho, alto y espacios a cada lado de lo seleccionado) y manejo con el mouse: arrastrar un mueble o una abertura por su muro con imán a bordes y vecinos, manijas para ancho y alto, flechas para ajustes de 10 y 100 mm, Esc para cancelar.
- [x] Habitaciones contiguas: una habitación se pega a otra por un punto cardinal y comparten el muro (se dibuja y se exporta una sola vez). Una puerta en el muro compartido se guarda una vez y cuenta para las dos: abre el hueco, bloquea tramos libres y avisa si un mueble la tapa, desde cualquiera de los dos lados. La vista se reencuadra sola y hay botón "Ver todo".
- [x] Armado paso a paso en 3D dentro del visor (botón Armado, "¿cómo se arma?"): piezas que llegan animadas, puntos de herraje señalados, acciones con medidas y comprobaciones, en tres niveles (guiado, normal, experto). Manual imprimible al mismo nivel. Tableros y tubo (`world_assembly`).
- [x] Uniones calculadas desde la geometría: de ahí salen la cantidad de herrajes, la posición de cada uno y el **plano de perforación** por pieza (`world_drilling`).
- [x] Plano de corte que prueba 8 acomodos por material y se queda con el que usa menos tableros y deja el retal más grande; el retal se marca en el dibujo.
- [x] Precios reales con libro de precios propio (`precios.json`): se anotan escribiendo ("precio melamina 18 blanco 185.000 en Madecentro") o los anota la IA del usuario por MCP (`prices_needed`, `price_set`), con tienda, enlace y fecha. El presupuesto deja el catálogo de ejemplo, marca faltantes y precios viejos, compra por caja o rollo y suma por tienda.
- [ ] **Cargar la casa real del autor** y anotar lo que falte.
- [x] Habitaciones en L y con columnas: macizos dentro de la habitación (columna, buitrón, chimenea, muro bajo, esquina cerrada). Descuentan piso, recortan baldosas, bloquean tramos de muro, chocan con los muebles y se exportan a Blender. Se crean y se mueven con palabras o con las flechas (`world_add_block`).
- [x] Electricidad: tomas, interruptores, datos y luces a alturas habituales, con palabras o repartidas solas; franjas de no perforar sobre cada punto; avisos de puntos tapados y de muebles que se fijan sobre una franja; GFCI en zonas húmedas; cajas, tubería y cable estimados en el presupuesto (`world_add_point`, `world_electrical`).
- [x] Estudio de sol: ciudad o coordenadas y orientación de la casa; posición del sol por fecha y hora; mancha de sol en el piso por cada ventana, con control de hora; horas de sol directo por ventana en solsticios y equinoccio; muebles asoleados (`world_set_site`, `world_sun`).
- [ ] Sol: sombra de aleros, vecinos y árboles; grosor del muro; sol sobre las caras de los muebles.
- [x] Cubierta sobre muebles de tablero y esquinas redondeadas en cubiertas (también en mesas de tubo): se corta rectangular y se redondea en casa con la plantilla a tamaño real del despiece; paso de redondeo en el armado; tapacanto ajustado; dibujo curvo en el visor.
- [ ] Curvas: repisas de remate en cuarto de círculo, radios distintos por esquina, geometría curva en la exportación a Blender; frentes curvos con tablero flexible.
- [x] Agua, desagüe y gas: puntos sueltos o el conjunto de un aparato (lavaplatos, lavamanos, lavadora, lavadero, sanitario, ducha, calentador, estufa) a alturas habituales; avisos de cajones o repisas contra el sifón, gas encerrado, electricidad junto al gas y tomas sin protección junto al agua; llaves, sifones y válvulas en el presupuesto (`world_add_fixture`).
- [ ] Instalaciones: tablero y circuitos, cargas; redes de agua con diámetros y pendientes; desagües de piso; ventilación de gas.
- [ ] Muros inclinados o curvos, niveles; puertas y ventanas en las caras de una esquina cerrada; importar RoomPlan/LiDAR.
- [x] Muebles sueltos en el cuarto: separación del muro (`gap`), "en el centro del cuarto", "sepáralo 60 cm", "gíralo", "pásalo al muro sur"; arrastrar hacia adentro los despega; avisos de pasillo angosto y de poco espacio frente a una puerta.
- [ ] Manija de fondo; ángulos libres (hoy un mueble mira a uno de los cuatro muros).
- [ ] Más vocabulario en el intérprete según lo que el autor escriba y no se entienda (registro de órdenes no entendidas).
- [ ] Más cosas que colocar: mesa de madera, cama, sofá y electrodomésticos como volúmenes; cajones en cualquier cuerpo.
- [ ] Validar el despiece de tableros y de perfiles con el operario de la tienda.

## M1a · "Mi primer mueble": un flujo completo

- [ ] Sistema de unión según herramientas del usuario: el plano de perforación por pieza ya existe (M1); falta exportarlo en el formato de la tienda, la plantilla imprimible (Objetos) y el encaje sin perforar. "Sin tornillos a la vista" predeterminado.
- [ ] Despiece en el **formato exacto** que reciben Madecentro y Homecenter (veta, cantos por lado, tolerancias): ir a la tienda y validarlo con el operario de la sierra antes de más 3D.
- [ ] Presupuesto completo: tableros enteros por formato, cantos, herrajes, reserva, con tienda y fecha visibles; renglones editables para lo que el motor no cotiza.
- [ ] Instrucciones de armado en PDF sin texto, con ampliaciones de herraje y pictogramas (el plan automático y el dibujo de líneas ya están en M1).
- [ ] Web mínima que conecta lo anterior: medidas → diseño → despiece → presupuesto → PDF. Tema claro y oscuro con tokens.
- [ ] Validación dura: sin validación verde del motor no hay lista de corte; la IA (del usuario, por MCP) elige entre opciones válidas y nunca inventa medidas.
- [ ] Prueba real: el autor diseña, manda a cortar y arma un mueble propio con Handy de principio a fin, y anota cada fricción. Después, otras personas.
- [ ] Sistema 32 mm, exportación CSV, `MotionSpec` por herraje (parte hecha), catálogos reales de 2 países.

## M1b · Perfiles de acero, segunda parte

Ver `docs/modulos/metal.md`.

- [ ] Más perfiles: rectangular, ángulo, platina, aluminio ranurado, perfilería de drywall.
- [ ] Más generadores: marco suelto, banco, pérgola, bastidor de drywall; cortes a inglete.
- [ ] Flecha y pandeo calculados con la inercia del perfil, en vez de la tabla de luces máximas.

## M2 · Editor completo y cocina

- [x] Cocina lineal por módulos sobre un muro: bajos con mesón corrido y altos, acomodados al punto de lavaplatos y al de gas, respetando ventanas y campana (`world_kitchen`, orden "cocina").
- [x] Electrodomésticos como volúmenes de referencia (nevera, estufa de piso, lavadora, lavavajillas, horno, microondas, secadora): se colocan por nombre, reemplazan un mueble, y avisan de conexiones que faltan y de poco espacio al frente (`world_place_appliance`).
- [x] Cocina con electrodomésticos: sitio reservado para nevera (en una punta), lavavajillas (junto al lavaplatos, bajo el mesón), horno (en su mueble, junto a la estufa) y estufa de piso (sobre el punto de gas). Respeta los aparatos que ya estén en el muro, parte el mesón por tramos y dice por qué no coloca lo que no cabe (`world_kitchen` con `appliances`, orden "cocina con nevera y lavavajillas").
- [x] La cocina pone sus tomas, si se le piden: una detrás de cada aparato nuevo (nevera, lavavajillas, horno) y las del mesón, una cada 1,2 m, lejos del gas y fuera del lavaplatos y de la estufa. Todas con protección GFCI, sumadas al precio y deshechas con la cocina. La toma detrás de un horno empotrado ya no cuenta como tapada (`world_kitchen` con `outlets`, orden "cocina con nevera y tomas").
- [x] Mueble puente sobre la nevera: la cocina con altos cierra el muro sobre cada nevera de la fila, con 50 mm de aire encima de ella y hasta la tapa de los altos. Se acomoda al alto real de la nevera, entra al precio y se va con el mismo "deshacer". Si no le quedan 300 mm o estorba algo, no se pone y dice por qué (`world_kitchen` con `bridge` y `height` en la nevera, órdenes "cocina con nevera de 185 cm de alto" y "cocina con nevera sin puente"). Y horno sin punto de gas: en una cocina eléctrica o de inducción el horno va igual en su mueble, lejos del lavaplatos y de la nevera, con la estufa encima, sin alto ni toma de mesón sobre él; si no cabe, dice cuánto pide y cuánto hay (`world_kitchen` con `oven`, orden "cocina con nevera y horno").
- [x] Cocina en L con esquinero ciego: "cocina en L" arma la cocina en dos muros. En el muro elegido llega hasta la esquina con un bajo esquinero de 1000 y un alto esquinero de 700, ciegos del lado de la esquina; el muro vecino arranca a 650 de ella (los altos a 400), con su mesón unido a tope. Cada brazo sale con las reglas de la cocina en línea, cada aparato va al brazo donde cabe, y lo que estorba en la esquina se dice. Entra al despiece, al precio y al armado, y un "deshacer" se lleva los dos brazos (`world_kitchen` con `corner`).
- [x] Isla automática: "cocina con isla" pone, frente a la fila y paralela a ella, una isla de guardado que mira hacia la fila: bajos de cocina con su cajonera y un mesón propio de punta a punta. Deja 1000 de pasillo entre los mesones (900 si no cabe) y 900 o más de paso detrás y en cada punta, lejos de puertas, columnas y muebles; en la L, también del brazo de giro. Si no cabe, la cocina sale igual y dice por qué, con sus números. Entra al despiece, al precio y al armado, y un "deshacer" se la lleva con la cocina (`world_kitchen` con `island`).
- [x] Calados dibujados y mesón por metro: el mesón lleva el hueco del lavaplatos y el de la estufa de empotrar, centrados en su módulo y a 50 del frente, con sus medidas en el 3D, el despiece, el plano de corte, el manual y Blender; se pueden pedir otras medidas. El mesón puede ser postformado, de granito o de cuarzo: sale de la melamina, se cotiza por metro, el cuerpo de los bajos baja lo que mide y, si pasa de la pieza más larga, va en piezas unidas sobre un costado y lejos de los calados (`world_kitchen` con `countertop` y `cutouts`, órdenes "cocina con mesón de granito" y "cocina con calado del lavaplatos de 76 x 44").
- [x] Horno de torre: "cocina con nevera y horno de torre" pone junto a la nevera tres cajas apiladas con el horno a la altura de la vista, sin mesón ni alto encima. Si no cabe en ninguna punta, dice por qué y cómo pedir el horno bajo. Entra al precio y se va con el mismo "deshacer" (`world_kitchen` con `tower` en el horno).
- [x] Costado de remate: si el lavavajillas no cabe junto al lavaplatos con un mueble al otro lado, va en la punta con un tablero de 18 mm que la cierra y sostiene el mesón. Lo demás de la cocina no se mueve. Entra al despiece y al precio con sus escuadras, su manual dice cómo se fija, y se va con el mismo "deshacer" (`world_kitchen`, `role: "panel"`).
- [x] Plano 2D de la casa y mover muros: un solo dibujante en el motor (`buildPlan`, `planSvg`, `describePlan`) con muros de su grosor y esquinas cerradas, puertas con su barrido, ventanas, pasos, macizos, muebles, puntos, cotas y cada habitación como recinto con área libre y perímetro. En el visor (sección Espacios) se selecciona con clic, se acerca con la rueda y se baja en SVG a escala. `moveWall` corre un muro sin mover nada de la casa, también uno compartido con la vecina, y si algo deja de caber dice por qué y hasta dónde se puede: arrastrándolo en el plano, con flechas, o con "corre el muro 30 cm hacia afuera" (`world_plan`, `world_move_wall`).
- [x] Puertas con lado y sentido y herramientas del plano: cada puerta guarda su bisagra y si abre hacia dentro, hacia afuera o es corrediza; el plano y el 3D dibujan su barrido y `world_check` avisa si algo queda donde abre (`door-swing`). En el plano se ponen puertas, ventanas y pasos con un clic y se dibujan habitaciones arrastrando, sueltas o pegadas a otras (`world_add_opening` con `hinge` y `swing`, `world_update_opening`, `world_draw_room`).
- [ ] Asistente de decisiones: cajón vs tapa con pistón, 15 vs 18 mm, telescópica vs oculta, con precio y movimiento de cada opción.

- [x] Menú de tres secciones: Espacios, Muebles, Objetos. Objetos aún no trae piezas: dice qué será.
- [ ] Tema claro y oscuro con tokens CSS; sigue al sistema y se puede forzar.
- [x] Espacios: recintos en L, T y U, muros interiores y trasladar habitaciones. La habitación sigue siendo un rectángulo: la forma la dan sus recortes (macizos a toda altura pegados a un muro), y el plano dibuja el piso con su contorno real y las cotas de las caras del recorte. Se crean con la herramienta Recorte o con palabras ("habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5"); los macizos se arrastran y se estiran en el plano con las mismas reglas de crearlos; la herramienta Muro pone tabiques; una habitación se traslada con lo que tiene dentro, arrastrando, con flechas o con palabras, y si comparte muro solo se corre a lo largo de él (`world_add_cutout`, `world_add_inner_wall`, `world_move_room`).
- [ ] Espacios: puertas en muros interiores y en las caras de un recorte; despegar una habitación de su vecina.

- [ ] Visor 3D (react-three-fiber), piezas desde `placement`, animación de apertura por pieza.
- [ ] Precio total en la esquina del visor con resumen al pasar el mouse; paneles plegables estilo Blender.
- [ ] Selección por pieza y módulo, comandos acotados a la selección, vista aislada (`/`) y sección.
- [ ] Instrucciones de armado dentro del visor 3D, con animación (el manual imprimible ya está en M1).
- [ ] Edición por arrastre de medidas (gizmos en caras) y panel de parámetros.
- [ ] Cotización en vivo en el lateral, con tienda, fecha y faltantes.
- [ ] Comandos en lenguaje natural ("ensancha 10 cm", "agrega una repisa") resueltos localmente o vía IA.
- [ ] Guardar/abrir `.handy.json`; PWA para uso offline.

## M3 · Escritorio (Tauri) e IA local

- [ ] Ejecutable Windows/macOS/Linux con la web embebida.
- [ ] API HTTP local (OpenAPI) + MCP por stdio y HTTP; detección automática por Claude Desktop/Claude Code.
- [ ] Puente para IAs locales (Ollama, LM Studio) con tool calling sobre el mismo esquema.

## M4 · Espacios avanzado (LiDAR y eléctrica)

- [ ] Puntos eléctricos con alturas por país e inferencia de canalización y circuitos con nivel de confianza.

- [ ] Importar RoomPlan JSON/USDZ, glTF, OBJ, PLY; detectar paredes, puertas, ventanas, enchufes si vienen.
- [ ] Colocar muebles en el espacio con snapping a paredes y detección de colisión con puertas/ventanas.
- [ ] Vista "proyección": medidas del mueble se adaptan al hueco disponible.

## M5 · Arquitectura, pisos y estructura

- [ ] Pisos, segunda parte: diagonal y espina de pez, plano numerado de cortes, enchape de paredes, laminado y vinílico, comparación cerámica vs porcelanato (ver `docs/modulos/pisos.md`).

- [ ] Electrodomésticos: biblioteca con medidas y conexiones, comando de reemplazo, servicios del mueble (desagüe, agua, gas, tomas) e iluminación integrada con recorrido de cable.
- [ ] Esfuerzos nivel 2: método de rigidez para muebles completos, mapa de color; nivel 3 preliminar para luces y aberturas en espacios.
- [ ] Muebles de ladrillo: generador de asador, aparejos, conteo de ladrillos y mortero, cotización.

- [ ] Estudio solar: posición del sol, sombras en el visor, horas de sol directo por fachada y ventana, diagrama anual.
- [ ] Capa eléctrica: alturas estándar de enchufes/interruptores por país, distancias a agua, conteo de puntos.
- [ ] Capa sanitaria: diámetros y pendientes de desagüe, trazado con avisos de pendiente insuficiente.

## M6 · Asistente de diseño y Objetos

- [ ] Colorimetría: paletas armónicas a partir del decorado del tablero y colores de la habitación; vista previa con texturas.
- [ ] Propuestas constructivas: cambiar a uniones ocultas, añadir refuerzos, dividir puertas, ajustar proporciones.
- [ ] Biblioteca de repuestos paramétricos imprimibles (soportes, tapas, patas, clips, tiradores) con export STL/3MF y tolerancias.
- [ ] Generación de repuestos desde el modelo del mueble (p.ej. tapa a medida para un herraje).
- [ ] Add-on de Blender para importar `.handy.json`; exportación IFC.

## M7 · "Diseña con mi presupuesto" (cuando 50 personas hayan terminado un mueble)

Con el espacio creado, el usuario fija un presupuesto y la IA propone tres variantes coherentes, cotizadas y verificadas. Diseño completo en `docs/investigacion/council-presupuesto-y-monetizacion.md`. Depende de que la cotización por proyecto y el flujo de closet de M1 ya estén en uso real.

- [ ] Caché de precios de 24 h y búsqueda por texto en `quote_project`; nesting por formato de tablero.
- [ ] Generador de cocina por módulos estándar y `layout_kitchen` sobre tramos libres del espacio.
- [ ] `get_space_context` desde `packages/spaces`; obstáculos automáticos para colisiones.
- [ ] Lista negra en el motor (muros, bajantes, gas, tablero) y supuestos declarados por propuesta.
- [ ] Contrato anti-alucinación en el MCP (cifras citadas por SKU) y conjunto de evaluación con 20–30 proyectos.
- [ ] Trazabilidad en `.handy.json`: qué calculó el motor y qué dijo la IA; historial de versiones de cotización.
- [ ] Modo taller (mercado secundario): precios propios, tarifa por módulo, margen; el cliente final no ve el costo desnudo.

## Más adelante

- Realidad aumentada en el teléfono para ver el mueble en el espacio.
- Marketplace comunitario de catálogos y modelos.
- Integración con cortadoras CNC (G-code/DXF por pieza).
