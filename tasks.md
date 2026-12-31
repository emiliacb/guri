# Tareas

De la conversación del 31/12/2026 sobre desplegar guri y empezar a usarlo. Ninguna está empezada.

## Decidido

### Que los agentes no dependan de una Mac

Hoy los comandos de los agentes solo corren en una Mac con Apple Silicon o en `boat`, que es pago. En Render, sin ninguna de las dos, los agentes conversan pero no ejecutan nada.

- [ ] Que `guri join` funcione en una máquina Linux dedicada, aparte del gateway
- [ ] Soportar x86 además de ARM
- [ ] Mantener el aislamiento: un usuario, una carpeta y una red por agente, con nono alrededor
- [ ] Probar que un agente no puede leer lo de otro ni las credenciales de la conexión

La restricción está en `plugins/machine/linux.js`, en `lacks()`. Lo que corre dentro de la VM de la Mac (`plugins/machine/guest`) ya es Linux; falta ver cuánto se puede reusar.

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

### Trabajar sobre una carpeta o un worktree local

Los agentes no ven las carpetas de la computadora. Hoy la vuelta es pasar por GitHub.

- [ ] Definir cómo compartir una carpeta elegida, con permiso explícito
- [ ] Resolver el riesgo: el agente podría modificar, borrar o enviar afuera lo que haya ahí

### Que el bot sepa qué estás viendo

Viene de otra sesión, "Captura de pantalla del bot".

- [ ] El estado de la pantalla en Markdown, para web, terminal y escritorio
- [ ] Una tool para que el bot pida ver la pantalla, con permiso de la persona
- [ ] Capturas de imagen, solo para lo visual

### Voz con TinyASR

Viene de la misma sesión. TinyASR transcribe en la máquina y Haiku corrige con el contexto de la conversación.

- [ ] Probar 20 o 30 frases reales, con spanglish, con y sin Haiku. Si no mejora claramente, no seguir
- [ ] Si funciona, sumarlo a la web y después al escritorio. El texto queda en el campo para revisarlo, sin enviarse solo

### Corregir la documentación del deploy

- [ ] `deploy/README.md` dice que los comandos de los agentes corren en el contenedor del gateway y pueden leer los datos y la key. Ya no es así: sin un lugar aislado no corren
- [ ] Explicar ahí qué hace falta para que los agentes ejecuten comandos

## Para empezar a usarlo

- [ ] Desplegar en Render y abrir el link `#invite=` de los logs. La imagen de Docker no se probó: solo se compiló y arrancó el binario, con otra versión de Bun
- [ ] Elegir dónde corren los comandos mientras no haya soporte para Linux: solo chat, una Mac o `boat`
