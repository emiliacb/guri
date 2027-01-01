# Tareas

De la conversación del 31/12/2026. Cada una se hace por separado; si necesita otra antes, lo dice. Las marcadas ya están en `main`; probadas acá, pero no todas en aparatos y servicios de verdad.

1. [x] Que los agentes ejecuten comandos en Linux, dentro de una máquina virtual creada con Firecracker. Hoy solo pueden en una Mac con chip de Apple o en Boat, que es pago. Incluye procesadores comunes (x86) y ARM, y descargar solo todo lo que necesita. Si la máquina no puede crear la máquina virtual, queda desactivada. (`lacks()` en `plugins/machine/linux.js`, y `plugins/machine/guest`)
3. [x] Que ande en Windows 11: guri prepara WSL2, el Linux que trae Windows, y se instala solo ahí. Pide permiso con un botón. Necesita la 1.
4. [ ] Conectar una compu con Linux usando `guri join`. Necesita la 1.
5. [x] Que en la Mac no haya que instalar nada a mano. Hoy pide `xcode-select --install`.
8. [x] Que los agentes trabajen en una máquina gratis de Render, separada de guri, que la despierta cuando hace falta. Solo guri puede mandarle comandos. Es lenta (0,1 CPU, 512 MB), tarda cerca de un minuto en despertar y hay 750 horas gratis por mes en total. Una máquina por persona, y adentro nono para separar a los agentes.
9. [x] Que esa máquina gratis recupere los archivos al despertar, con el plugin Files y un bucket, porque al dormirse se borra todo. Necesita la 8.
10. [x] Hacer un script que instala guri en Vultr al crear el servidor, con HTTPS, y muestra el link que te hace dueño. US$5 por mes solo guri; apagado se cobra igual.
14. [x] Escribir en el repo la regla de mirar [TUI SDK](https://tui-sdk.dev) antes de hacer algo en la terminal, y copiar cómo lo resuelve, sin instalarlo: es experimental, pide Node y obligaría a reescribir cómo se dibuja la terminal.
15. [x] Ordenar el código de arrastrar en la terminal, que mezcla filas, tarjetas, favoritos y partes. (`plugins/tui/drag.js`)
16. [x] Que en la terminal Escape y el clic afuera cierren siempre lo que está más arriba.
17. [x] Saltar a un canal en la terminal escribiendo cómo empieza su nombre, sin chocar con los atajos de una letra.
18. [x] Que la web se instale como app en el celular y en la compu, con su ícono y su ventana. (Falta el manifest, y la Content-Security-Policy del gateway lo bloquea)
19. [x] Que la web avise con claridad cuando no hay conexión o guri está caído. (Con un service worker)
20. [x] Recibir avisos con la app cerrada. Hoy hay que tener la página abierta. Necesita la 18 en iPhone. (`plugins/wui/notify.js`)
21. [x] Probar la app en un iPhone y un Android reales. Necesita la 18.
22. [x] Poder sumar computadoras desde Ajustes → Computers, con un interruptor para el dueño, que viene prendido y avisa si al apagarlo se desconecta alguna. Hoy hay que escribir `"computers": {}` dentro de `plugins`, en `config.json`.
23. [x] Botón "Usar esta computadora" en la app de escritorio, por workspace, que muestre si está conectada. Hoy hay que correr `guri join` aparte.
24. [x] Publicar una app de escritorio para descargar, sin necesitar el repo, Bun ni Rust.
26. [x] Probar TinyASR, que pasa la voz a texto en tu máquina, con 20 o 30 frases reales y spanglish, con y sin Haiku. Haiku corrige mirando solo los últimos mensajes. Si no mejora claramente, no se sigue. Haiku quedó puesto sin probarlo, por decisión del dueño.
27. [x] Escribir hablando en la web. El texto queda para revisarlo y no se envía solo. Necesita la 26.
28. [x] Escribir hablando en la app de escritorio. Necesita la 26.
29. [x] Corregir `deploy/README.md`: dice que los agentes pueden leer los datos y la clave de guri, y ya no es así. Explicar ahí qué hace falta para que ejecuten comandos.
30. [x] Instalar guri en Render y abrir el link `#invite=` de los logs. La imagen de Docker no se probó: solo se compiló y arrancó el programa, con otra versión de Bun. Hasta que estén la 1 o la 8, los agentes solo conversan.
31. [x] Revisar todo el código: cómo se manejan los errores y si queda registrado el stack trace, que dice en qué línea falló.
32. [x] Encontrar por qué un plugin hecho con guri, en Render, hizo desaparecer el texto del chat, y por qué la validación lo dejó pasar.
33. [x] Validar mejor los plugins antes de prenderlos, para que uno que rompe la pantalla no llegue a usarse. Conviene hacer antes la 32.
34. [x] Que si un plugin falla se rompa solo su parte y el resto siga andando (degradación elegante). Definir qué partes no puede romper nunca, empezando por leer y escribir en el chat.
35. [x] Poder recuperar guri desde la pantalla cuando falla todo, sin entrar al servidor.
36. [x] Botón para reiniciar solo el gateway, sin reiniciar el servidor ni el contenedor.
37. [x] Que haya una sola propuesta pendiente por plugin: la nueva reemplaza a la anterior. Hoy se juntan varias, y "Use" queda para siempre aunque responda que ya está prendido.
38. [x] Poder rechazar la propuesta de un plugin.
39. [x] Poder transferir la propiedad del workspace a otro usuario.
40. [ ] Que guri exponga un servidor MCP, para que otra IA, como Claude, se conecte y hable con sus agentes o les dé tareas sin correr nada en su máquina.
41. [x] Que encriptar la base y empezar de cero no dejen a guri sin poder abrir (error 502).
42. [x] Que no falle ninguna prueba, tampoco las que ya fallaban antes.
43. [x] Que los agentes de la gente invitada puedan usar la computadora.
44. [x] Que los atajos de la app de escritorio anden en Linux y Windows, con Ctrl en lugar de ⌘.

## Descartadas

- 2. Probar que en Linux un agente no pueda leer lo ajeno
- 6. Que guri detecte si una máquina puede aislar a los agentes
- 7. Correr una prueba corta en Render
- 11. Guía para actualizar guri y copiar los datos en Vultr
- 12. Comprobar que Vultr VX1 permite máquinas virtuales
- 13. Publicar guri en el Marketplace de Vultr
- 25. Firmar la app para Mac
