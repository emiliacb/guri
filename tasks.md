# Tareas

De la conversación del 31/12/2026 sobre desplegar guri y empezar a usarlo. Ninguna está empezada.

## Decidido

### Que los agentes no dependan de una Mac

Hoy los comandos de los agentes solo corren en una Mac con Apple Silicon o en `boat`, que es pago. En Render, sin ninguna de las dos, los agentes conversan pero no ejecutan nada.

guri prepara todo solo: la persona no instala nada a mano. Lo que el sistema no deja hacer sin permiso, como activar WSL2 en Windows, se pide con un botón.

- [ ] Que guri descargue lo que necesita, con versión fija y comprobando que sea el archivo esperado, como ya hace en la Mac
- [ ] Sacar de la Mac el paso de `xcode-select --install`, que hoy es a mano

Son tres tareas, y ninguna reemplaza a la otra.

#### Detectar si la máquina puede aislar a los agentes

La computadora del gateway se usa solo si ahí se puede crear una VM o un contenedor. Si no se puede, como quizás pase en Render, queda desactivada.

- [ ] Detectarlo probando si funciona, y no por el sistema operativo como hace hoy `lacks()`
- [ ] Aplicar lo mismo a las máquinas que se suman con `guri join`
- [ ] Mostrar en Ajustes → Computers si está desactivada y por qué
- [ ] Decidir qué se usa en cada caso: VM, Docker, o Docker solo cuando no hay VM
- [ ] Comprobar qué permite Render

#### Una VM con Firecracker, en Linux y Windows

Firecracker crea la VM en Linux, y en Windows 11 dentro de WSL2. La Mac sigue con la herramienta de Apple, que ya funciona. Se eligió porque está hecho para correr código ajeno, prende rápido y gasta poco.

- [ ] Crear la VM en Linux con Firecracker, en la máquina del gateway o en otra conectada con `guri join`
- [ ] Preparar el kernel y el sistema que arranca Firecracker, que no usa el disco de la Mac tal como está
- [ ] Soportar x86 además de ARM
- [ ] Que en Windows guri prepare WSL2 y se instale adentro, sin pasos a mano
- [ ] Probar que un agente no puede leer lo de otro, ni los datos y las keys de guri

La restricción está en `plugins/machine/linux.js`, en `lacks()`. Lo que corre dentro de la VM de la Mac (`plugins/machine/guest`) ya es Linux; falta ver cuánto se puede reusar.

#### Un plugin para las máquinas gratis de Render

Un servicio gratis aparte del gateway, que se duerme sin uso y que el gateway despierta cuando un agente tiene que correr algo.

- [ ] Despertarlo, correr los comandos ahí y mantenerlo despierto mientras trabajan
- [ ] Que solo el gateway pueda mandarle comandos, porque su dirección es pública
- [ ] Guardar y restaurar los archivos con el plugin Files y un bucket, porque al dormirse se borra todo
- [ ] Decidir cómo se separan las personas y los agentes: un servicio por persona, nono adentro, o las dos cosas
- [ ] Probar si alcanza: 0,1 CPU, 512 MB, cerca de un minuto para despertar y 750 horas por mes entre todos los servicios gratis

### Un template para Vultr

- [ ] Un script de instalación que se pega al crear el servidor y deja guri andando, con HTTPS
- [ ] Mostrar cómo encontrar el link `#invite=` del dueño en ese servidor
- [ ] Explicar cómo actualizar guri y cómo copiar los datos
- [ ] Comprobar en un servidor VX1 que se pueden crear máquinas virtuales. Vultr dice que esa línea lo permite; de los planes comunes no hay confirmación
- [ ] Cuando esté probado, publicarlo en el Marketplace. Hay que registrarse como vendedor y que Vultr lo apruebe

Precios al 31/12/2026: US$5 por mes solo para guri (1 GB), y US$41 para que los agentes corran en el mismo servidor (VX1, 2 CPU, 4 GB, con disco). Esto último necesita antes la VM en Linux. Un servidor apagado se sigue cobrando.

### Usar TUI SDK como referencia para la terminal

Antes de hacer algo en la terminal de guri, mirar cómo lo resuelve [TUI SDK](https://tui-sdk.dev), de Vercel Labs, y copiar esa forma. No se suma como dependencia: es experimental, pide Node y habría que reescribir el dibujo de `plugins/tui`.

- [ ] Dejar la regla escrita donde la lean los agentes que trabajan en el repo
- [ ] Separar por casos el código de arrastrar (`plugins/tui/drag.js`), que hoy mezcla filas, tarjetas, favoritos y partes
- [ ] Que Escape y el clic afuera cierren siempre lo que está más arriba, con una sola regla
- [ ] Saltar a un canal escribiendo cómo empieza su nombre, sin chocar con los atajos de una letra

### Que la web funcione como PWA

Hoy la web se adapta al celular, pero no tiene manifest ni service worker. Los avisos los crea la página abierta (`plugins/wui/notify.js`).

- [ ] Que se pueda instalar en el celular y en la computadora: manifest, íconos y ventana propia
- [ ] Permitir el manifest en la Content-Security-Policy del gateway, que hoy lo bloquea
- [ ] Que los avisos lleguen con la app cerrada, con push y un service worker
- [ ] Que al abrirla sin conexión o con el gateway caído lo diga, en vez de mostrar el error del navegador
- [ ] Probarla en un iPhone y un Android reales

## Propuesto, sin decidir

### Sumar computadoras desde el menú, sin editar el JSON

`computers` es una parte opcional del plugin `machine` ("Isolated agents"), y el interruptor del menú no llega a ella. Hay que escribir `"computers": {}` en `config.json`.

- [ ] Poner un interruptor para el dueño en Ajustes → Computers
- [ ] Decidir si viene prendido por defecto (propuesta: sí)
- [ ] Avisar antes de apagarlo si eso desconecta computadoras

### Conectar la computadora desde la app de escritorio

Hoy la app es solo una pantalla, y para prestar la computadora hay que correr `guri join` aparte.

- [ ] Botón "Usar esta computadora" en cada workspace, sin copiar un código
- [ ] Mostrar si está conectada, y manejar varios workspaces a la vez

### App descargable

No hay releases: la ventana se compila desde el código, con Rust.

- [ ] Publicar una app que no necesite el repo, Bun ni Rust
- [ ] Decidir si se firma para macOS, que requiere una cuenta paga de Apple Developer

### Voz con TinyASR

Viene de otra sesión, "Captura de pantalla del bot". TinyASR transcribe en la máquina y Haiku corrige la transcripción viendo solo los últimos mensajes de la conversación, no la pantalla.

- [ ] Probar 20 o 30 frases reales, con spanglish, con y sin Haiku. Si no mejora claramente, no seguir
- [ ] Si funciona, sumarlo a la web y después al escritorio. El texto queda en el campo para revisarlo, sin enviarse solo

### Corregir la documentación del deploy

- [ ] `deploy/README.md` dice que los comandos de los agentes corren en el contenedor del gateway y pueden leer los datos y la key. Ya no es así: sin un lugar aislado no corren
- [ ] Explicar ahí qué hace falta para que los agentes ejecuten comandos

## Para empezar a usarlo

- [ ] Desplegar en Render y abrir el link `#invite=` de los logs. La imagen de Docker no se probó: solo se compiló y arrancó el binario, con otra versión de Bun
- [ ] Elegir dónde corren los comandos mientras no haya soporte para Linux: solo chat, una Mac o `boat`
