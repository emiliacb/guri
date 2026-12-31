# Tareas

De la conversación del 31/12/2026. No se empezó ninguna. Cada una se hace por separado; si necesita otra antes, lo dice.

1. [ ] Que los agentes ejecuten comandos en Linux, dentro de una máquina virtual creada con Firecracker. Hoy solo pueden en una Mac con chip de Apple o en Boat, que es pago. Incluye procesadores comunes (x86) y ARM, y descargar solo todo lo que necesita. (`lacks()` en `plugins/machine/linux.js`, y `plugins/machine/guest`)
2. [ ] Probar que un agente en Linux no pueda leer lo de otro, ni los datos y las claves de guri. Necesita la 1.
3. [ ] Que ande en Windows 11: guri prepara WSL2, el Linux que trae Windows, y se instala solo ahí. Pide permiso con un botón. Necesita la 1.
4. [ ] Conectar una compu con Linux usando `guri join`. Necesita la 1.
5. [ ] Que en la Mac no haya que instalar nada a mano. Hoy pide `xcode-select --install`.
6. [ ] Que guri pruebe si una máquina puede aislar a los agentes. Si no puede, la desactiva y dice por qué en Ajustes → Computers. Vale también para las conectadas con `guri join`.
7. [ ] Correr una prueba corta en Render para saber qué permite: máquina virtual, Docker o nono.
8. [ ] Que los agentes trabajen en una máquina gratis de Render, separada de guri, que la despierta cuando hace falta. Solo guri puede mandarle comandos. Es lenta (0,1 CPU, 512 MB), tarda cerca de un minuto en despertar y hay 750 horas gratis por mes en total. Conviene hacer antes la 7.
9. [ ] Que esa máquina gratis recupere los archivos al despertar, con el plugin Files y un bucket, porque al dormirse se borra todo. Necesita la 8.
10. [ ] Hacer un script que instala guri en Vultr al crear el servidor, con HTTPS, y muestra el link que te hace dueño. US$5 por mes solo guri; apagado se cobra igual.
11. [ ] Escribir cómo actualizar guri y copiar los datos en Vultr. Necesita la 10.
12. [ ] Comprobar que un servidor VX1 de Vultr permite crear máquinas virtuales. Sirve para tener a guri y a los agentes en el mismo servidor, por US$41 por mes (2 CPU, 4 GB y disco).
13. [ ] Publicar guri en el Marketplace de Vultr. Hay que registrarse como vendedor y Vultr lo tiene que aprobar. Necesita la 10.
14. [ ] Escribir en el repo la regla de mirar [TUI SDK](https://tui-sdk.dev) antes de hacer algo en la terminal, y copiar cómo lo resuelve, sin instalarlo: es experimental, pide Node y obligaría a reescribir cómo se dibuja la terminal.
15. [ ] Ordenar el código de arrastrar en la terminal, que mezcla filas, tarjetas, favoritos y partes. (`plugins/tui/drag.js`)
16. [ ] Que en la terminal Escape y el clic afuera cierren siempre lo que está más arriba.
17. [ ] Saltar a un canal en la terminal escribiendo cómo empieza su nombre, sin chocar con los atajos de una letra.
18. [ ] Que la web se instale como app en el celular y en la compu, con su ícono y su ventana. (Falta el manifest, y la Content-Security-Policy del gateway lo bloquea)
19. [ ] Que la web avise con claridad cuando no hay conexión o guri está caído. (Con un service worker)
20. [ ] Recibir avisos con la app cerrada. Hoy hay que tener la página abierta. Necesita la 18 en iPhone. (`plugins/wui/notify.js`)
21. [ ] Probar la app en un iPhone y un Android reales. Necesita la 18.
22. [ ] Poder sumar computadoras desde Ajustes → Computers, con un interruptor para el dueño que avise si al apagarlo se desconecta alguna. Hoy hay que escribir `"computers": {}` dentro de `plugins`, en `config.json`.
23. [ ] Botón "Usar esta computadora" en la app de escritorio, por workspace, que muestre si está conectada. Hoy hay que correr `guri join` aparte.
24. [ ] Publicar una app de escritorio para descargar, sin necesitar el repo, Bun ni Rust.
25. [ ] Firmar esa app para Mac. Requiere una cuenta paga de Apple. Necesita la 24.
26. [ ] Probar TinyASR, que pasa la voz a texto en tu máquina, con 20 o 30 frases reales y spanglish, con y sin Haiku. Haiku corrige mirando solo los últimos mensajes. Si no mejora claramente, no se sigue.
27. [ ] Escribir hablando en la web. El texto queda para revisarlo y no se envía solo. Necesita la 26.
28. [ ] Escribir hablando en la app de escritorio. Necesita la 26.
29. [ ] Corregir `deploy/README.md`: dice que los agentes pueden leer los datos y la clave de guri, y ya no es así. Explicar ahí qué hace falta para que ejecuten comandos.
30. [ ] Instalar guri en Render y abrir el link `#invite=` de los logs. La imagen de Docker no se probó: solo se compiló y arrancó el programa, con otra versión de Bun.

## Preguntas abiertas

- **Para la 6:** si una máquina no puede crear la máquina virtual, ¿se usa Docker, que protege menos, o queda desactivada?
- **Para la 8:** ¿una máquina por persona, nono adentro para separar a los agentes, o las dos?
- **Para la 22:** ¿el interruptor viene prendido? Propuesta: sí.
- **Para la 30:** hasta que estén la 1 o la 8, ¿los agentes solo conversan, o trabajan en una Mac o en Boat?
