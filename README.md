# Handy

**Handy** es tu taller virtual: un duplicado de tu casa donde tú y tu IA planifican muebles, pisos y estructuras sobre el espacio real. Es una herramienta open source para la persona que hace las cosas por sí misma: diseña tu cocina, tu closet o tu piso, manda a cortar en la tienda y ármalo en casa como un mueble de IKEA, sin tornillos a la vista ni perforaciones milimétricas. Calcula cuánto te va a costar con **precios de tiendas cercanas en tiempo real** y conecta **tu propia IA** (Claude, ChatGPT o un modelo local) para que te ayude a diseñar y decidir.

> Estado: **pre-alpha / planificación**. El motor (`@handy/core`) y el servidor MCP ya funcionan por línea de comandos. La app web y el ejecutable de escritorio están en diseño. Ver [docs/03-roadmap.md](docs/03-roadmap.md).

## La idea

Prototipos **rápidos y fieles** a lo que quieres, hechos en el navegador o en el ejecutable, que salen sin fricción a Blender y otros programas profesionales para presentarlos o fabricarlos. Un menú de tres secciones:

| Sección | Enfoque | Qué resuelve |
| --- | --- | --- |
| **Espacios** | interfaz y medidas de apartamentos, cuartos y casas | Dibujar el mapa del lugar con grosor de muros, puertas y ventanas; importar escaneos LiDAR del iPhone; **pisos**: despiece de cerámica o porcelanato, cajas, pega y boquilla; puntos eléctricos con inferencia de canalización; reglas de tuberías; estudio de luz solar. |
| **Muebles** | interfaz y medidas de muebles de madera, tablero, ladrillo y perfiles de acero | Gabinetes, closets, cajoneras y bibliotecas en melamina; mesas y estanterías de tubo; asadores y mesones de ladrillo (pendiente). Sistema de unión según tus herramientas (perforación en la tienda o plantilla impresa), lista de corte, herrajes con su movimiento, cotización en tiempo real, decisiones como cajón o tapa con pistón, e instrucciones de armado. |
| **Objetos** | cosas pequeñas | Repuestos, accesorios y **plantillas de perforado** paramétricos, listos para imprimir en 3D en STL/3MF. |

Transversal a las tres: **simulación de esfuerzos** para saber si una repisa, un asador o un espacio aguanta la carga, **cotización** con precios locales, **exportación** a glTF/OBJ/STL/DXF/PDF, y un servidor [MCP](https://modelcontextprotocol.io) para que Claude, Claude Code, Cursor, Ollama u otras IAs del PC diseñen y coticen contigo.

Lee la visión en [docs/01-vision.md](docs/01-vision.md), la arquitectura en [docs/02-arquitectura.md](docs/02-arquitectura.md) y cada sección en [docs/modulos/](docs/modulos/).

## Prueba lo que ya existe

Requisitos: Node 20+ y pnpm 10+.

```bash
pnpm install
pnpm build
pnpm test
```

Diseña un armario de 800 x 2000 x 500 mm con 3 repisas, 2 puertas y zócalo, unido con minifix (sin tornillos visibles):

```bash
pnpm cli cabinet --width 800 --height 2000 --depth 500 --shelves 3 --doors 2 --plinth 80 --joinery minifix
```

Obtienes la lista de corte, los m² y tableros necesarios, avisos de diseño (pandeo de repisas, puertas demasiado anchas, uniones visibles) y una cotización con el catálogo de ejemplo. Añade `--wall-left` para simular un muro pegado al mueble y ver si la puerta choca al abrir. Agrega `--json` para obtener el modelo completo con posiciones 3D de cada pieza.

### Tu casa como mundo

Genera el mundo de ejemplo (dos habitaciones con muebles) y su modelo para Blender:

```bash
pnpm --filter @handy/core demo:world
```

Quedan `docs/ejemplos/apartamento-demo.world.json` y `docs/ejemplos/apartamento-demo.gltf`. Abre el segundo en Blender con File › Import › glTF 2.0.

![Mundo de ejemplo exportado a glTF](docs/ejemplos/apartamento-demo.png)

### El visor: clic y di qué quieres

```bash
pnpm web
```

Abre http://localhost:5174. Verás tu mundo en 3D. Arriba, junto al nombre, está el menú de tres secciones: **Espacios** (el plano de la casa), **Muebles** (el visor de siempre) y **Objetos** (llega en una próxima versión). **Haz clic en un muro, un mueble, una puerta o una ventana** y escribe abajo lo que quieres, en tus palabras:

| Seleccionas | Escribes |
| --- | --- |
| un muro | `pon una puerta de 80 x 205 a 2 m de la pared izquierda` · `ventana de 120 x 100 centrada, antepecho 110` · `armario de 800 x 2000 x 500 a 60 cm de la derecha con 2 puertas y 3 repisas` · `closet de 180 x 220 x 60 con 2 divisiones, barra y 3 cajones` · `cajonera de 80 x 90 x 50` · `mesa de tubo de 120 x 75 x 60` · `estantería metálica de 100 x 200 x 40 con 5 niveles` · `cocina con nevera y lavavajillas` · `cocina con nevera, lavavajillas y tomas` · `cocina en L` · `cocina con isla` · `cocina con mesón de granito` · `grosor 20 cm` · `corre el muro 30 cm hacia afuera` · `achica 20 cm` |
| un mueble | `ensancha 10 cm` · `muévelo 30 cm a la derecha` · `agrega una repisa` · `2 divisiones` · `3 cajones` · `con barra de colgar` · `sin tornillos a la vista` · `quítalo` |
| una puerta o ventana | `muévela 20 cm a la derecha` · `90 x 210` · `céntrala` · `quítala` · en una puerta: `que abra hacia afuera` · `bisagra a la derecha` · `cambia la bisagra` · `que sea corrediza` |
| una habitación | `piso de porcelanato 60 x 60` · `piso de cerámica 45 x 45 trabado` · `junta 3` · `alto 2,6 m` · `llámala Estudio` |
| nada | `cocina de 2,8 x 2,4 m` · `baño de 1,5 x 2,2 al este de la cocina` · `alcoba de 3,2 x 3 al sur de la sala desplazada 50 cm` |

Las habitaciones se pegan unas a otras por punto cardinal y comparten el muro. Una puerta puesta en ese muro vale para los dos lados; se toma del lado desde el que estás mirando, para que izquierda y derecha coincidan con lo que ves.

![Casa de cuatro habitaciones](docs/mocks/visor-casa.png)

También puedes usar el mouse: **arrastra** lo seleccionado para moverlo por su muro (se imanta a esquinas, puertas y muebles vecinos), tira de los **cuadros naranjas** para cambiar ancho y alto, y usa las **flechas** para ajustes de 10 mm, o 100 con Mayús. Las medidas de lo seleccionado se ven sobre la vista.

Cada cambio se valida (si no cabe, no se aplica y te dice por qué), actualiza el precio de la esquina, se puede deshacer y se guarda en tu archivo de mundo. Si tu IA cambia el mundo por MCP, el visor se actualiza solo. Lo que el intérprete no entiende te lo deja listo para copiar a tu IA.

![Visor de Handy](docs/mocks/visor-real.png)

El botón **Despiece** entrega un documento imprimible para la tienda: cuántos tableros comprar, la lista de piezas con sus cantos y el plano de corte tablero por tablero. Handy prueba 8 acomodos por material y se queda con el que usa menos tableros; el retal que sobra queda marcado. Hay un ejemplo en `docs/ejemplos/apartamento-demo-despiece.html`.

El botón **Armado** abre el armado paso a paso en 3D del mueble seleccionado: las piezas llegan a su sitio, se señala dónde va cada herraje y al lado está qué hacer, con medidas, y qué comprobar. Hay tres niveles: guiado (una pieza por paso, para tu primer mueble), normal y experto. También se abre escribiendo "¿cómo se arma?". Desde ahí se descarga el manual para imprimir, que al final trae el **plano de perforación** de cada pieza. Ejemplo en `docs/ejemplos/apartamento-demo-armado.html`.

Para comprobar todo de una vez (compilar, tipos, pruebas del motor y pruebas en navegador real):

```bash
pnpm check
```

En **Espacios** ves la casa desde arriba: muros con su grosor, puertas con su barrido, ventanas, columnas, muebles, puntos, las medidas de cada muro y el nombre, los m² libres y el perímetro de cada habitación. Clic para seleccionar, la rueda acerca y aleja, y arrastrar en vacío mueve la vista. Arrastra un muro de la habitación seleccionada para **correrlo**: lo de la casa no se mueve, y si el muro es compartido la vecina se achica lo mismo. También con palabras ("corre el muro 30 cm hacia afuera", "que la habitación mida 4 m de ancho") o con las flechas. **Descargar plano** baja el SVG para abrirlo o imprimirlo a escala. Escribe "plano" o "vista 3d" para cambiar de vista.

Con las herramientas del plano (**Puerta**, **Ventana**, **Paso**, teclas P, W y A) pones una abertura con un clic sobre el muro: se ve antes de ponerla, con sus medidas hasta las esquinas, y en rojo si no cabe. Una puerta abre hacia el lado del muro donde está el puntero; luego cambias su bisagra o la abres al otro lado con los botones del panel, con F y Mayús+F, o con palabras ("que abra hacia el baño", "bisagra a la derecha", "corrediza"). Si un mueble queda donde abre la hoja, Handy avisa y pinta el barrido. Con **Habitación** (H) arrastras un rectángulo para crear un cuarto: si lo apoyas en la cara de afuera de un muro, comparte ese muro con la habitación de al lado. Con **Recorte** (C) arrastras dentro de una habitación, pegado a un muro, para volverla una L, una T o una U; con **Muro** (M) dibujas un tabique dentro de ella. Esc vuelve a Seleccionar.

Con una habitación seleccionada, arrastra su piso para **trasladarla** entera, con todo lo que tiene dentro, o usa las flechas (10 mm; con Mayús, 100). Una habitación pegada a otra se corre a lo largo del muro que comparten, sin despegarse; "muévela con sus vecinas 1 m al norte" mueve el grupo. Un macizo seleccionado (un recorte, una columna, un muro interior) se arrastra y se estira de sus tiradores, con imán a los muros.

Las habitaciones no tienen que ser rectángulos limpios. Sin nada seleccionado, "habitación en L de 5 x 4 sin la esquina noreste de 2 x 1,5" la crea ya en L (también en U o en T). Con la habitación seleccionada: "recorta la esquina noreste 2 x 1,5 m" la vuelve una L, "recorte de 2 x 1 al centro del muro norte" una U, "muro interior de 2 m desde el muro norte a 1,5 m del muro oeste" pone un tabique, y "columna de 30 x 30 a 2 m del muro oeste y 1 m del muro norte" o "buitrón de 60 x 40 en la esquina suroeste" ponen lo que estorba. El piso descuenta lo que ocupan y los muebles avisan si se meten en ellos.

También caben los puntos eléctricos. Con un muro seleccionado: "toma a 1 m de la izquierda", "interruptor", "toma de mesón a 60 cm de la derecha". Con la habitación: "2 luces", "reparte las tomas". Handy dibuja sobre cada punto la franja por donde suele ir la tubería, avisa si vas a colgar un mueble justo ahí o si un mueble tapa una toma, y suma cajas, tubería y cable al presupuesto. Son alturas habituales, no una revisión de norma.

Y el sol. Di "estamos en Bogotá" y, si hace falta, "el muro norte mira al este". Luego "sol a las 3 pm" o el botón **Sol**: Handy pinta en el piso dónde entra el sol por cada ventana a esa hora y fecha, y en cada habitación dice cuántas horas de sol directo recibe cada ventana en junio, marzo y diciembre.

Los muebles pueden llevar cubierta y esquinas redondeadas: "isla de 180 x 90 x 60 con 4 cajones y esquinas redondeadas", "ponle cubierta", "radio 8 cm". La tienda corta rectangular y tú redondeas en casa: el despiece trae la plantilla de cada radio a tamaño real y el armado explica cómo hacerlo.

Y el agua y el gas: con un muro seleccionado, "punto de lavaplatos a 1,5 m de la izquierda", "punto de lavadora", "punto de gas". Handy avisa si pones una cajonera donde va el sifón, si el gas queda encerrado en un mueble, o si hay una toma sin protección junto al agua.

Con los puntos puestos, una cocina sale de una palabra: selecciona el muro y escribe "cocina". Handy pone el módulo del lavaplatos sobre su desagüe, el de la estufa sobre el gas, la cajonera al lado, un mesón corrido encima y los altos donde no hay ventana. Cada módulo se ajusta después como cualquier mueble.

Si le dices con qué aparatos, les guarda el sitio: "cocina con nevera y lavavajillas" pone la nevera en una punta y el lavavajillas junto al lavaplatos, bajo el mesón. "cocina con nevera, lavavajillas y horno" suma un mueble para el horno junto a la estufa, y "cocina con estufa de piso" la pone sobre el punto de gas. Si tu cocina es eléctrica o de inducción y en el muro no hay punto de gas, el horno va igual en su mueble, lejos del lavaplatos y de la nevera, y la estufa va encima: ahí queda la zona de cocción, con el espacio de la campana libre. Si prefieres el horno a la altura de la vista, "cocina con nevera y horno de torre" pone junto a la nevera una torre de tres cajas con el horno en la del medio, sin mesón ni alto encima. Si el lavaplatos queda cerca de la punta y al otro lado del lavavajillas no cabe un mueble, la punta se cierra con un costado de remate: un tablero que sostiene el mesón. Si ya hay una nevera o una lavadora en ese muro, la cocina la rodea. Lo que no cabe no se coloca, y Handy dice por qué.

Si la cocina lleva altos, sobre la nevera va además un mueble puente: deja 50 mm de aire encima de ella y llega hasta donde llegan los altos. Así la cocina se ve cerrada y el precio es el de la cocina completa. Handy supone una nevera de 1,75 m de alto. Si la tuya mide otra cosa, dilo: "cocina con nevera de 185 cm de alto". Y si no quieres el mueble: "cocina con nevera sin puente", o "ningún puente", o "el puente no lo quiero".

Si la cocina va en dos muros, escribe "cocina en L". En el muro seleccionado llega hasta la esquina con un esquinero: un mueble de 1 m ciego del lado de la esquina, con su puerta hacia el cuarto. El muro vecino sigue a 65 cm de la esquina, con su mesón unido a tope al otro. Puedes decir hacia dónde gira y cuánto mide cada brazo: "cocina en L a la izquierda", "cocina en L de 3 m y 2 m". Lo demás se pide igual, y cada aparato va al brazo donde cabe. Si algo estorba en la esquina, Handy dice qué es y en qué muro.

El mesón lleva dibujados sus calados: el del lavaplatos y el de la estufa, centrados en su módulo, a 5 cm del frente, con sus medidas en el 3D, el despiece y el manual. Si tu lavaplatos trae otra plantilla, pídelo así: "cocina con calado del lavaplatos de 76 x 44". Y si lo quieres de otro material, "cocina con mesón de granito", de cuarzo o postformado: sale del tablero, se cotiza por metro y, si es muy largo, va en piezas unidas lejos de los calados.

Si quieres una isla, escribe "cocina con isla". Handy la pone frente a la fila, paralela a ella, con sus puertas y cajones mirando hacia la cocina: deja 1 m de pasillo entre los dos mesones y 90 cm o más de paso detrás y en cada punta. Lleva una cajonera, frente a la estufa si la hay, y su propio mesón. Puedes pedir su ancho y el pasillo: "cocina con isla de 1,8 m", "cocina con isla y pasillo de 1,1 m". Si el cuarto no da para ella, la cocina se arma igual y Handy dice cuánto falta.

Y si agregas "y tomas", la cocina pone también sus tomas: "cocina con nevera, lavavajillas y tomas". Sale una detrás de cada aparato nuevo y las del mesón, una cada 1,2 m, lejos del gas y fuera del lavaplatos y de la estufa. Todas llevan protección GFCI, entran al precio y se van con el mismo "deshacer". Sin pedirlas, la cocina no crea ninguna: dice cuáles faltan.

Los electrodomésticos también entran sueltos, como volúmenes: "nevera a 10 cm de la derecha", "lavadora", o sobre un mueble, "cámbialo por un lavavajillas". No se cotizan ni se arman, pero Handy avisa si les falta la toma, el agua o el gas cerca, o si no queda espacio al frente para abrirlos.

Un mueble no tiene que ir pegado a un muro. Con la habitación seleccionada, "mesa de tubo de 120 x 75 x 60" o "isla de 180 x 90 x 60 con 4 cajones" lo pone en el centro. Con el mueble seleccionado: "sepáralo 60 cm", "en el centro del cuarto", "gíralo", "pásalo al muro sur", "pégalo al muro". Con el mouse, arrastrarlo hacia adentro lo despega; la tecla R lo gira. Handy avisa si queda un pasillo de menos de 60 cm o poco espacio frente a una puerta.

Los números sin unidad se leen como se habla en obra: menos de 10 son metros, menos de 300 centímetros, el resto milímetros. La respuesta siempre repite la medida en mm.

### Conectar Handy a Claude (MCP)

```bash
pnpm mcp
```

Configuración para Claude Desktop o Claude Code (`claude mcp add handy -- pnpm --dir /ruta/a/Handy mcp`):

```json
{
  "mcpServers": {
    "handy": {
      "command": "pnpm",
      "args": ["--dir", "/ruta/a/Handy", "mcp"],
      "env": { "HANDY_WORLD": "/ruta/a/mi-casa.world.json", "HANDY_CATALOG": "/ruta/a/mi-catalogo.json" }
    }
  }
}
```

Herramientas expuestas hoy: las del mundo (`world_create`, `world_describe`, `world_add_room`, `world_add_opening`, `world_free_runs`, `world_place_cabinet`, `world_place_frame`, `world_place_appliance`, `world_update_item`, `world_command`, `world_remove_item`, `world_add_block`, `world_remove_block`, `world_add_point`, `world_add_fixture`, `world_kitchen`, `world_electrical`, `world_set_site`, `world_sun`, `world_check`, `world_quote`, `world_cutplan`, `world_assembly`, `world_drilling`, `world_floor_plan`, `world_export_gltf`) las de precios (`prices_needed`, `price_set`, `price_list`, `price_remove`) y las de mueble suelto (`design_cabinet`, `cutlist`, `search_prices`, `check_collisions`). Con `HANDY_WORLD` eliges el archivo de tu mundo. Ver [docs/modulos/ia-mcp.md](docs/modulos/ia-mcp.md).

### Usar tus precios locales

Handy arranca con un catálogo de ejemplo en dólares, con precios ficticios. Para tener precios reales, anótalos en la barra de órdenes: `precio melamina 18 blanco 185.000 en Madecentro`, `la bisagra vale 4.500 en Homecenter`. O pídeselos a tu IA: ella ve qué falta con `prices_needed`, los busca en tus tiendas y los anota con `price_set`, con tienda, enlace y fecha. Con el primer precio propio, el presupuesto deja el catálogo de ejemplo y marca como faltante lo que aún no tenga precio. Quedan en `precios.json`, junto a tu mundo.

También puedes usar un catálogo completo: copia `packages/core/data/catalog-ejemplo.json`, pon los precios de tu ferretería o distribuidor de tableros y pásalo con `--catalog` o la variable `HANDY_CATALOG`. Los adaptadores a tiendas reales se describen en [docs/modulos/cotizacion.md](docs/modulos/cotizacion.md).

## Estructura del repositorio

```
Handy/
├── packages/core/        Motor: modelo, generadores, lista de corte, validaciones, cotización
├── apps/mcp-server/      Servidor MCP (stdio) para IAs
├── apps/web/             Visor web del mundo (three.js): clic para seleccionar y comandos en español
├── apps/desktop/         Ejecutable (Tauri) que empaqueta la web + API local  [en diseño]
└── docs/                 Visión, arquitectura, roadmap, módulos, decisiones (ADR), ejemplos, mocks de UI
```

## Contribuir

Lee [CONTRIBUTING.md](CONTRIBUTING.md). Los primeros temas abiertos están en el [roadmap](docs/03-roadmap.md) y en cada documento de módulo bajo "Preguntas abiertas". Especialmente útiles: catálogos de precios por país, medidas estándar y normativas locales, y modelos de repuestos imprimibles.

## Licencia

MIT. Ver [LICENSE](LICENSE).
