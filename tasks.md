# Tareas

De la conversación del 31/12/2026. Todavía no se empezó ninguna.

## Vamos a hacerlo

### 1. Que los agentes puedan trabajar sin una Mac

Hoy los agentes ejecutan comandos solo en una Mac con chip de Apple o en Boat, que es pago. En Render, sin ninguna de las dos, solo conversan.

**En una compu o un servidor**

Cada sistema crea una máquina virtual, que es una computadora cerrada dentro de la tuya. Linux usa Firecracker. Windows 11 usa Firecracker dentro de WSL2, el Linux que trae Windows. La Mac sigue como está. Elegimos Firecracker porque está hecho para correr código ajeno, prende rápido y gasta poco.

- [ ] Hacerlo andar en Linux, tanto donde está guri como en otra compu conectada con `guri join`
- [ ] Preparar el sistema que corre adentro, porque Firecracker no usa el de la Mac tal como está
- [ ] Que ande en procesadores comunes (x86) y no solo en ARM
- [ ] Que en Windows guri prepare WSL2 y se instale solo ahí
- [ ] Probar que un agente no pueda leer lo de otro, ni tus datos, ni tus claves

**Que guri haga todo solo**

Nadie instala nada a mano. Si el sistema exige un permiso, guri lo pide con un botón.

- [ ] Que descargue lo que necesita y compruebe que sea el archivo correcto, como ya hace en la Mac
- [ ] Sacar el paso manual de la Mac (`xcode-select --install`)
- [ ] Que pruebe si la máquina puede crear ese espacio cerrado. Si no puede, queda desactivada y Ajustes → Computers dice por qué. Vale también para las compus conectadas con `guri join`
- [ ] Decidir qué hacer si no puede crear la máquina virtual: usar Docker, que protege menos, o desactivarla
- [ ] Comprobar qué permite Render

**En una máquina gratis de Render**

Es otro servicio, separado de guri. Se duerme cuando nadie lo usa y guri lo despierta.

- [ ] Despertarlo, correr los comandos y mantenerlo despierto mientras trabaja
- [ ] Que solo guri pueda mandarle comandos, porque su dirección es pública
- [ ] Guardar los archivos afuera con el plugin Files y un bucket, y traerlos de vuelta, porque al dormirse se borra todo
- [ ] Decidir cómo separar a personas y agentes: una máquina por persona, nono adentro, o las dos
- [ ] Probar si alcanza. Es lenta (0,1 CPU, 512 MB), tarda cerca de un minuto en despertar y hay 750 horas gratis por mes entre todos los servicios

### 2. Instalar guri en Vultr

- [ ] Hacer un script que se pega al crear el servidor y deja guri andando, con HTTPS
- [ ] Mostrar dónde está el link que te hace dueño (`#invite=`)
- [ ] Explicar cómo actualizar guri y copiar los datos
- [ ] Comprobar que los servidores VX1 permiten crear máquinas virtuales. Vultr dice que sí; de los comunes no se sabe
- [ ] Cuando esté probado, publicarlo en su Marketplace. Hay que registrarse como vendedor y Vultr lo tiene que aprobar

Precios al 31/12/2026: US$5 por mes solo guri (1 GB). US$41 con los agentes en el mismo servidor (VX1, 2 CPU, 4 GB y disco), que necesita antes la tarea 1. Apagado se cobra igual.

### 3. Copiar las buenas ideas de TUI SDK en la terminal

Antes de hacer algo en la terminal, mirar cómo lo resuelve [TUI SDK](https://tui-sdk.dev), de Vercel Labs, y copiarlo. No lo instalamos: es experimental, pide Node y obligaría a reescribir cómo se dibuja la terminal.

- [ ] Escribir esa regla en el repo, para que la sigan todos los agentes
- [ ] Ordenar el código de arrastrar, que hoy mezcla filas, tarjetas, favoritos y partes
- [ ] Que Escape y el clic afuera cierren siempre lo que está más arriba
- [ ] Saltar a un canal escribiendo cómo empieza su nombre, sin chocar con los atajos de una letra

### 4. Que la web se pueda instalar como app (PWA)

Hoy se adapta al celular, pero no se instala, y los avisos dependen de tener la página abierta.

- [ ] Instalarla en el celular y en la compu, con su ícono y su ventana
- [ ] Permitirlo en las reglas de seguridad de la web, que hoy lo bloquean
- [ ] Recibir avisos con la app cerrada
- [ ] Avisar con claridad si no hay conexión o guri está caído
- [ ] Probarla en un iPhone y un Android reales

## Falta que lo decidas

### 5. Sumar computadoras desde el menú

Hoy hay que editar un archivo a mano, porque el interruptor del menú no llega a esa función.

- [ ] Poner un interruptor para el dueño en Ajustes → Computers
- [ ] Decidir si viene prendido. Propuesta: sí
- [ ] Avisar antes de apagarlo si desconecta computadoras

### 6. Conectar tu compu desde la app de escritorio

Hoy la app solo muestra guri. Para que los agentes usen tu compu hay que correr `guri join` aparte.

- [ ] Un botón "Usar esta computadora" en cada workspace, sin copiar códigos
- [ ] Mostrar si está conectada, y que ande con varios workspaces a la vez

### 7. Una app para descargar

Hoy hay que compilarla desde el código, con Rust.

- [ ] Publicar una app que no necesite el repo, Bun ni Rust
- [ ] Decidir si se firma para Mac, que requiere una cuenta paga de Apple

### 8. Escribir hablando

TinyASR pasa la voz a texto en tu máquina. Haiku corrige los errores mirando solo los últimos mensajes de la conversación, no la pantalla. La idea viene de otra sesión, "Captura de pantalla del bot".

- [ ] Probar 20 o 30 frases reales, con spanglish, con y sin Haiku. Si no mejora claramente, no seguir
- [ ] Si funciona, sumarlo a la web y después al escritorio. El texto queda para que lo revises y no se envía solo

### 9. Corregir la guía de instalación en servidores

- [ ] Dice que los agentes corren al lado de guri y pueden leer tus datos y tu clave. Ya no es así: sin un lugar aislado no ejecutan nada
- [ ] Explicar qué hace falta para que ejecuten comandos

## Para empezar a usar guri

- [ ] Instalarlo en Render y abrir el link `#invite=` que aparece en los logs. La imagen de Docker no se probó: solo se compiló y arrancó el programa, con otra versión de Bun
- [ ] Elegir dónde trabajan los agentes hasta que esté la tarea 1: solo chat, una Mac o Boat

## Dónde está cada cosa en el código

- **Tarea 1:** `lacks()`, en `plugins/machine/linux.js`, limita todo a la Mac mirando el sistema operativo. Lo que corre dentro de la máquina virtual está en `plugins/machine/guest` y ya es Linux; falta ver cuánto se reusa
- **Tarea 3:** arrastrar está en `plugins/tui/drag.js`
- **Tarea 4:** faltan el manifest y el service worker. La Content-Security-Policy del gateway bloquea el manifest. Los avisos están en `plugins/wui/notify.js`
- **Tarea 5:** `computers` es una parte opcional del plugin `machine` ("Isolated agents"). Se prende con `"computers": {}` dentro de `plugins`, en `config.json`
- **Tarea 9:** `deploy/README.md`
