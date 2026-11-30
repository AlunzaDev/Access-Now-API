# Contrato de la API

Convenciones que comparten Access-Now-API y Access-Now-Frontend. Son las mismas de COTIZA (`cotizapp-backend/docs/contrato-api.md`). Todas las rutas cuelgan de `/api`.

## Errores

Toda respuesta de error usa el mismo cuerpo JSON:

```json
{ "ok": false, "message": "Texto para mostrar al usuario", "statusCode": 400, "details": null }
```

- `message` siempre es legible por el usuario; nunca incluye stack traces ni detalles internos.
- `details` es `null` o un objeto con información estructurada (por ejemplo `{ "fields": ["correo"] }` en un duplicado, o `{ "retryAfterSeconds": 60 }` en un 429).
- El backend construye el cuerpo con `ErrorService.send` / `ErrorService.handleApiError` (`api/middlewares/errors/error-handler.ts`); no se responde `{ error }` ni `{ msg }`.

| Estado | Cuándo |
|---|---|
| 400 | Datos inválidos: DTO, JSON mal formado, campos no permitidos, regla que no se cumple (por ejemplo desactivarte a ti mismo) |
| 401 | Sin token, token inválido o expirado, credenciales incorrectas, enlace de recuperación inválido |
| 403 | El rol o el perfil no permiten la acción, usuario o perfil inactivo |
| 404 | El recurso no existe, o la ruta `/api/*` no existe |
| 409 | Conflicto: clave duplicada (correo, nombre de perfil), registro en uso |
| 413 | Cuerpo demasiado grande |
| 429 | Demasiados intentos (login, recuperación de contraseña). Trae el encabezado `Retry-After` |
| 500 | Error inesperado (mensaje genérico) |
| 503 | Servicio externo caído (SMTP) |

Reglas del frontend:

- Lee el cuerpo y lanza `ApiError(message, statusCode, details)`.
- Un 401 en una petición con sesión cierra la sesión. En login y recuperación de contraseña, no.

## Respuestas exitosas

- Un registro (crear, leer, actualizar, eliminar): el objeto directo, sin envolver. Crear responde `201`.
- Un listado: `{ "items": [...], "total": n }` (ver "Paginación").
- Login y renovar sesión: `{ "token": "…", "usuario": { …, "modules": [...], "proyectos": [{ "id", "nombre", "clave", "estado" }] } }`. `SUPER_ROLE` recibe todos los proyectos; `ADMIN_ROLE`, sus proyectos activos.
- Nunca se responde `password` ni tokens de recuperación.
- Nunca se responden `enrollmentTokenHash` ni `enrollmentTokenExpiresAt`; el token de enrolamiento se muestra una vez.

### Auditoría visible

Toda entidad de negocio incluye `creadoPor`, `creadoEn`, `actualizadoPor` y `actualizadoEn`. `creadoPor` y
`actualizadoPor` identifican públicamente al usuario con al menos `{ "id", "nombre" }`; una operación
automática se representa como `Sistema`. Las fechas usan ISO 8601. El cliente no envía ni puede modificar
estos campos.

Los boletos incluyen además un historial inmutable de acciones relevantes (creación, validación,
cancelación, reasignación y cambios de estado), con acción, actor y fecha.

## Paginación

Todos los listados usan la misma convención:

- Query: `desde` (offset, base 0, por defecto 0) y `limite` (por defecto 10; 50 en perfiles; máximo 100).
- Filtro de texto opcional: `buscar`.
- Los listados de usuarios, proyectos, perfiles y eventos aceptan `estado=activo|inactivo`; omitirlo muestra ambos.
- Respuesta `200`: `{ "items": [...], "total": n }`, donde `total` es el número de registros que cumplen el filtro (no solo los de la página).
- Una lista vacía responde `200` con `{ "items": [], "total": 0 }`, nunca `404`.
- Valores inválidos se corrigen (negativos a 0, no numéricos al valor por defecto, más de 100 a 100).

## Cuerpos

- Cada campo tiene un solo nombre canónico.
- Un campo desconocido responde `400` "Campos no permitidos: …" al crear y al actualizar.
- En una actualización (`PATCH`) solo se cambian los campos enviados. `permissionProfileId: null` quita el perfil.

## Reglas de validación compartidas

El frontend valida lo mismo antes de enviar; el backend es la fuente de verdad.

| Regla | Valor |
|---|---|
| Contraseña | Mínimo 8 caracteres, sin espacios, con mayúscula, minúscula y número (`domain/policies/user/password-policy.ts`) |
| Correo | `texto@dominio.ext` sin espacios, extensión de 2 o más caracteres; se guarda en minúsculas |
| Ids | UUID; un id con otro formato responde `404` como si no existiera |
| Rol | `SUPER_ROLE` o `ADMIN_ROLE` (por defecto `ADMIN_ROLE`) |
| Perfil | Obligatorio y activo para `ADMIN_ROLE`; se ignora para `SUPER_ROLE` |
| Módulos de un perfil | Al menos uno de `users`, `permissionProfiles`, `projects`, `events`, `tickets`, `scanners`, `orders`, `history` ("Ver historial": no es una sección, permite ver el historial de boletos y dispositivos) |
| Clave de proyecto | Única; se guarda en mayúsculas, sin acentos y con guiones (`"Estadio gdl"` → `ESTADIO-GDL`), máximo 40 |
| Ubicación de proyecto | `latitud` y `longitud` se envían ambas o ninguna; aceptan `null` para quitarla; rangos -90..90 y -180..180 |
| Imagen de proyecto | Multipart campo `imagen`; JPG, PNG o WebP; máximo 5 MB |
| Capacidad de evento | Entero positivo opcional. `null` significa sin límite; no puede reducirse por debajo de los boletos activos |
| Zona horaria (`zonaHoraria`) | Del **proyecto**: nombre IANA válido, por defecto `America/Mexico_City`. Los eventos la muestran (solo lectura) y no la aceptan en su body (`400` "La zona horaria es del proyecto") |
| Estado comercial de boleto | `DISPONIBLE`, `RESERVADO`, `VENDIDO`, `CANCELADO` o `REEMBOLSADO`. Por edición solo `DISPONIBLE` ↔ `RESERVADO` → `VENDIDO`; un vendido no vuelve a disponible (se cancela). Un boleto usado o anulado ya no se edita (`409`) |
| Estado de acceso de boleto | Calculado, no guardado: `VIGENTE`, `USADO`, `ANULADO`, `EVENTO_INACTIVO`, `NO_VENDIDO`, `NO_VIGENTE` (antes del inicio) o `NO_UTILIZADO` (ya terminó) |
| QR de boleto | Token opaco `AN1.<base64url>` de 32 bytes aleatorios. SHA-256 se usa para validarlo y AES-256-GCM para recuperarlo con autorización; nunca aparece en listados |
| MAC de dispositivo | Se normaliza como `AA:BB:CC:DD:EE:FF`; única dentro del proyecto; opcional solo para gateways |
| IPv4 de dispositivo | Cuatro octetos decimales entre 0 y 255 |
| Terminal | Es el carril físico. Requiere `gatewayId`, `puertaId`, `mac` y `sentido`: `ENTRADA`, `SALIDA` o `BIDIRECCIONAL` |
| Gateway | No acepta campos de terminal; no se elimina mientras tenga terminales (`409`) |
| `proyectoIds` de un usuario | UUIDs de proyectos existentes. Se ignora para `SUPER_ROLE`. Un admin solo asigna sus propios proyectos (403 si no) y debe dejar al menos uno; los proyectos que no ve se conservan |

## Endpoints

| Método y ruta | Quién | Respuesta |
|---|---|---|
| `GET /ping`, `GET /health` | Público | Estado del servicio y de la base |
| `GET /proyectos/:proyectoId/boletos` | Módulo `tickets` y acceso al proyecto | `{ items, total }`; filtros `eventoId`, `estadoVenta`, `zonaId`, `buscar`, `desde`, `limite`. Nunca incluye tokens. Cada boleto trae `ubicacion`: `{ zonaId, asientoId, zona, seccion, fila, asiento, texto }` (nombres al emitir) o `null` sin localidades |
| `POST /proyectos/:proyectoId/boletos` | Módulo `tickets` y acceso al proyecto | Boleto (`201`) y `token` visible una vez. Requiere `eventoId`; titular y estado comercial son opcionales. Con localidades requiere `zonaId`: en una general no lleva asiento; en una numerada `asientoId` o, sin él, el siguiente libre (opcional `seccionId`). Zona que no es localidad, asiento de otra zona o asiento en una general → `400`; evento inactivo, sin cupo, localidad cerrada o llena, asiento ocupado o bloqueado → `409` |
| `POST /proyectos/:proyectoId/boletos/lote` | Módulo `tickets` y acceso al proyecto | `{ items, total }` (`201`), cada elemento con token visible una vez. `cantidad` de 1 a 1000; con localidades `zonaId` (y `seccionId` opcional en numeradas): asigna los asientos libres en orden, todo o nada (`409` "Solo quedan N asientos libres…") |
| `GET /proyectos/:proyectoId/boletos/asientos-libres?eventoId=&seccionId=` | Módulo `tickets` y acceso al proyecto | `{ seccion, zona, filas: [{ id, nombre, asientos: [{ id, nombre }] }] }`: asientos activos sin boleto activo en el evento. La sección debe ser de una localidad numerada del evento (`404`) |
| `PATCH /proyectos/:proyectoId/boletos/:id/ubicacion` | Módulo `tickets` y acceso al proyecto | Mueve el boleto a otra localidad o asiento de su evento: `{ zonaId, asientoId?, seccionId? }`, mismas reglas que al crear. Usado o anulado → `409`. Queda en el historial (`UBICACION_CAMBIADA`) |
| `GET/PATCH /proyectos/:proyectoId/boletos/:id` | Módulo `tickets` y acceso al proyecto | Detalle (con `historial` solo si el usuario tiene el permiso `history`) / boleto actualizado. Otro proyecto responde `404` |
| `POST /proyectos/:proyectoId/boletos/:id/reemitir-qr` | Módulo `tickets` y acceso al proyecto | Revoca la credencial anterior y responde el token nuevo una sola vez |
| `GET /proyectos/:proyectoId/boletos/:id/qr` | Módulo `tickets` y acceso al proyecto | Devuelve el QR activo y registra `QR_CONSULTADO`. Un boleto antiguo sin copia cifrada debe reemitirse una vez |
| `GET /proyectos/:proyectoId/boletos/:id/pdf` | Módulo `tickets` y acceso al proyecto | `application/pdf` (`inline`, `boleto-<folio>.pdf`): boleto electrónico en hoja carta: talón con QR grande, folio, titular, correo y fecha de emisión; cuerpo con evento, horario, lugar con enlace al mapa y organizador; condiciones de uso abajo. Registra `QR_CONSULTADO` (`detalle.medio: "PDF"`). Boleto anulado → `409` |
| `POST /proyectos/:proyectoId/boletos/pdf` | Módulo `tickets` y acceso al proyecto | `{ ids }` (1 a 200): un PDF con un boleto por página, en ese orden. Alguno ajeno o inexistente → `404`; anulado → `409` |
| `POST /proyectos/:proyectoId/boletos/:id/enviar` | Módulo `tickets` y acceso al proyecto | `{ correo? }`: envía el PDF adjunto al correo dado o al del titular (sin ninguno → `400`). Solo boletos vendidos (`409`). Si el boleto no tenía correo, guarda ese. Cada intento queda en `boleto_envios` y en el historial (`ENVIADO` / `ENVIO_FALLIDO`); el boleto lleva `estadoEnvio` (`NO_ENVIADO`, `ENVIADO`, `ERROR`), `enviadoEn` y `enviadoA`, aparte del estado de venta. Si el correo falla → `503` (queda registrado) |
| `GET /proyectos/:proyectoId/boletos/:id/envios` | Módulo `tickets` y acceso al proyecto | `{ items, total }`: intentos de envío `{ id, correo, estado, error, creadoEn, actor }`, el más reciente primero |
| `DELETE /proyectos/:proyectoId/boletos/:id` | Módulo `tickets` y acceso al proyecto | Cancela el boleto, revoca su QR y libera capacidad; no elimina su auditoría. Ya cancelado o ya usado → `409` |
| `POST /v1/tickets/validate` | Gateway (token operativo y `X-Device-Fingerprint`) | Cuerpo `{ token, terminalMac? }`. Consume atómicamente un boleto vendido, vigente y de un evento activo del proyecto del gateway, si la puerta de la terminal atiende su zona (si no: `RECHAZADO` "Boleto de <zona>: entra por <puertas>", sin usarlo). Siempre `200` con `{ acceso: "CONCEDIDO"\|"RECHAZADO", message, boleto }`: un QR desconocido, cancelado o de otro proyecto es `RECHAZADO` con `boleto: null`. `boleto` trae solo `{ id, folio, eventoNombre, titularNombre, ubicacion, estadoAcceso, usadoEn }` (`ubicacion` es el texto, o `null`) (nunca correo ni teléfono). El intento queda en el historial con el gateway y la terminal (por MAC) |
| `GET /v1/tickets/catalogo?cursor=` | Gateway (token operativo y `X-Device-Fingerprint`) | Catálogo para validar sin internet: eventos activos del proyecto que están en curso o empiezan en menos de 24 h (`eventos: [{ id, nombre, inicio, fin }]`, instantes ISO) y sus boletos `[{ id, eventoId, folio, titularNombre, hash, estado: VALIDO\|USADO\|NO_VALIDO, zonaId, zona }]`. `terminales: [{ mac, puerta, zonaIds }]` son las terminales activas del gateway con las zonas de su puerta (lista vacía: cualquier zona), para aplicar la regla de puerta sin internet. `hash` es el SHA-256 del QR activo (nunca el QR). Sin cursor (o si entró un evento nuevo a la ventana) `modo: "completo"`: solo vendidos; con cursor `modo: "cambios"`: todo boleto tocado desde entonces (ventas, cancelaciones, QR reemitidos con su hash nuevo, usos en otra puerta). Responde `cursor` para la siguiente llamada |
| `POST /v1/tickets/escaneos-offline` | Gateway (token operativo y `X-Device-Fingerprint`) | `{ escaneos: [{ hash, escaneadoEn, terminalMac? }] }` (1 a 500) de pases que el gateway dio sin internet. Se aplican en orden de hora: `ACEPTADO` (marca usado con la hora real), `DUPLICADO` (ya se había usado: queda en el historial), `NO_VALIDO` (estaba cancelado o con QR reemitido: queda en el historial) o `DESCONOCIDO`. Idempotente: reenviar lo mismo no duplica nada. Una hora futura se toma como ahora. Responde `{ resultados: [{ hash, resultado }] }` |
| `POST /auth/login` | Público | `{ token, usuario }`. Cuerpo `{ correo, password }`. `usuario.proyectos`: `[{ id, nombre, clave, estado, zonaHoraria }]` de los proyectos que puede abrir |
| `GET /auth/renew` | Sesión | `{ token, usuario }` actualizados |
| `POST /auth/forgot-password` | Público | `{ message }`, igual exista o no la cuenta |
| `GET /auth/reset-password/:token` | Público | Página HTML para elegir la contraseña nueva |
| `POST /auth/reset-password` | Público | `{ message }`. Cuerpo `{ token, newPassword, confirmPassword? }` |
| `GET /usuarios` | Módulo `users` | `{ items, total }` (`desde`, `limite`, `buscar`). Un admin solo ve a los usuarios de sus proyectos (y a sí mismo) |
| `POST /usuarios` | Módulo `users` | Usuario creado (`201`) |
| `GET/PATCH /usuarios/:id` | Módulo `users` | Usuario |
| `DELETE /usuarios/:id` | `SUPER_ROLE` | Usuario eliminado |
| `GET /perfiles-permisos/modulos` | Módulo `permissionProfiles` | `{ items, total }` con los módulos disponibles |
| `GET /perfiles-permisos` | Módulo `permissionProfiles` | `{ items, total }` (`desde`, `limite`, `buscar`) |
| `POST /perfiles-permisos` | Módulo `permissionProfiles` | Perfil creado (`201`) |
| `GET/PATCH /perfiles-permisos/:id` | Módulo `permissionProfiles` | Perfil |
| `DELETE /perfiles-permisos/:id` | `SUPER_ROLE` | Perfil eliminado; `409` si tiene usuarios |
| `GET /proyectos` | Módulo `projects` | `{ items, total }` (`desde`, `limite`, `buscar` por nombre, clave o ciudad). Un admin solo ve los suyos |
| `POST /proyectos` | `SUPER_ROLE` | Proyecto creado (`201`); acepta `latitud`/`longitud` y `zonaHoraria`; `409` si la clave existe |
| `GET/PATCH /proyectos/:proyectoId` | Módulo `projects` y acceso al proyecto | Proyecto; PATCH acepta `latitud`/`longitud`; `403` si no es de sus proyectos |
| `PUT /proyectos/:proyectoId/imagen` | Módulo `projects` y acceso al proyecto | Proyecto actualizado. Multipart campo `imagen` |
| `DELETE /proyectos/:proyectoId/imagen` | Módulo `projects` y acceso al proyecto | Proyecto actualizado con `img: ""` |
| `DELETE /proyectos/:proyectoId` | `SUPER_ROLE` | Proyecto eliminado con sus asignaciones a usuarios, su recinto, sus dispositivos y sus archivos. Con eventos o boletos no se elimina (`409` "El proyecto tiene N eventos y N boletos: desactívalo en lugar de borrarlo") |
| `GET /proyectos/:proyectoId/dispositivos` | Módulo `scanners` y acceso al proyecto | `{ items, total }`; filtros `tipo`, `gatewayId`, `buscar`, `desde`, `limite` |
| `POST /proyectos/:proyectoId/dispositivos` | Módulo `scanners` y acceso al proyecto | Dispositivo creado (`201`). Una terminal activa encola `CONFIGURAR_TERMINAL` y queda `configEstado: PENDIENTE` |
| `GET/PATCH/DELETE /proyectos/:proyectoId/dispositivos/:id` | Módulo `scanners` y acceso al proyecto | Dispositivo; otro proyecto responde `404`. En terminales: cambio de IP, puerta o sentido, o reactivación → `CONFIGURAR_TERMINAL`; desactivar o borrar → `ELIMINAR_TERMINAL`; cambio de gateway o de MAC → ambos. Renombrar no encola nada |
| `POST /proyectos/:proyectoId/dispositivos/:id/token-enrolamiento` | Módulo `scanners` y acceso al proyecto | Solo gateway; recibe vigencia de 1/24/168 horas y enrolamiento de 30/90 días o sin vencimiento; token visible una vez |
| `GET/POST /proyectos/:proyectoId/eventos` | Módulo `events` y acceso al proyecto | Lista paginada o crea un evento con fechas `YYYY-MM-DD` y horas `HH:mm` |
| `GET/PATCH/DELETE /proyectos/:proyectoId/eventos/:id` | Módulo `events` y acceso al proyecto | Consulta, actualiza o elimina un evento del proyecto; otro proyecto responde `404`. Un evento con boletos no se elimina (`409`): se desactiva, y desactivado no deja entrar ni genera boletos |
| `PUT/DELETE /proyectos/:proyectoId/eventos/:id/imagen` | Módulo `events` y acceso al proyecto | Sube, reemplaza o elimina la foto; multipart `imagen`, JPG/PNG/WebP, máximo 5 MB |
| `GET /proyectos/:proyectoId/eventos/:id/localidades` | Módulo `events` y acceso al proyecto | `{ localidades, capacidad, capacidadAVenta }`. Cada localidad: `{ zonaId, zona: { nombre, clave, color, tipo, estado }, capacidadZona, capacidad, capacidadEfectiva, aVenta, boletos }` + auditoría. `capacidad` es la suma de todas (null sin localidades) y `capacidadAVenta` la de las que están a la venta |
| `PUT /proyectos/:proyectoId/eventos/:id/localidades` | Módulo `events` y acceso al proyecto | Reemplaza el conjunto: `{ localidades: [{ zonaId, capacidad?, aVenta? }] }` (máx. 200; `capacidad` null = toda la zona; `aVenta` true por defecto). Zona de otro proyecto o capacidad mayor que la de la zona → `400`. Quitar una localidad con boletos, dejarla con menos capacidad que sus boletos o que todas juntas no alcancen los boletos activos del evento → `409`. Responde como el `GET` |
| `POST /proyectos/:proyectoId/dispositivos/:id/revocar-enrolamiento` | Módulo `scanners` y acceso al proyecto | Solo gateway. Invalida el token operativo y cualquier token de enrolamiento sin usar; el gateway sigue registrado y activo (`enrolado: false`). Evento `REVOCADO`. `409` si no está enrolado ni tiene token vigente |
| `GET /proyectos/:proyectoId/dispositivos/:id/estado` | Módulo `scanners` y acceso al proyecto | `{ tipo, enLinea, ultimaConexion, umbralFueraDeLineaMs, enrolamiento, configEstado, configError, gateway }`. En línea solo con un heartbeat dentro del umbral (`DEVICE_OFFLINE_AFTER_MS`, 180 s por defecto); una terminal, solo si su gateway está en línea y la reporta |
| `GET /proyectos/:proyectoId/dispositivos/:id/historial` | Módulos `scanners` y `history`, y acceso al proyecto (sin `history` → `403`) | `{ items, total }` (`desde`, `limite`), más reciente primero. Eventos inmutables: `TOKEN_GENERADO`, `ENROLADO`, `REENROLADO`, `CONECTADO`, `DESCONECTADO`, `ENROLAMIENTO_VENCIDO`, `ERROR`, `TERMINAL_DETECTADA`, `ALERTA_SEGURIDAD`, `REVOCADO`, con `detalle`, `creadoEn` y `actor` |
| `GET /proyectos/:proyectoId/dispositivos/:id/comandos` | Módulo `scanners` y acceso al proyecto | `{ items, total }` (`desde`, `limite`), más reciente primero: la cola del gateway o los comandos de la terminal. Cada uno: `{ id, gatewayId, terminalId, tipo, estado, payload, resultado, error, intentos, entregadoEn, finalizadoEn, creadoPor, creadoEn, actualizadoPor, actualizadoEn }` |
| `POST /proyectos/:proyectoId/dispositivos/:id/sincronizar` | Módulo `scanners` y acceso al proyecto | Comando creado (`201`). Gateway: `SINCRONIZAR` con todas sus terminales activas (`409` si no tiene). Terminal: `CONFIGURAR_TERMINAL` otra vez (`409` si está inactiva) |
| `POST /proyectos/:proyectoId/dispositivos/:id/comandos/:comandoId/cancelar` | Módulo `scanners` y acceso al proyecto | Comando `CANCELADO`; solo si está `PENDIENTE` (`409` si ya se entregó); sus terminales quedan en `ERROR` para reaplicarlas |
| `GET /v1/me` | Gateway (`Authorization: Bearer <token operativo>` y `X-Device-Fingerprint`) | `{ device: { id, name, fingerprint }, service: { type, expires_at, settings } }`; `settings` igual que en el enrolamiento; `401 Invalid token`, `Enrollment expired`, `Device fingerprint required` o `Device fingerprint mismatch` |
| `POST /v1/device/heartbeat` | Gateway (token operativo y `X-Device-Fingerprint`) | Cuerpo `{ version?, ip?, terminales?, resultados? }`, todo opcional. `terminales` (máx. 256, solo cuando cambian): lista completa `{ mac, ip, modelo?, enLinea?, ultimaConexion? }`; MAC conocida actualiza IP y presencia, MAC nueva se registra como terminal `CONFIGURADA` (`TERMINAL_DETECTADA`), las que faltan quedan fuera de línea. `resultados` (máx. 100): `{ id, ok, error?, datos? }` de comandos entregados; en `SINCRONIZAR`, `datos.terminales: [{ mac, ok, error? }]`. Responde `{ ok: true, serverTime, intervaloSegundos, comandos: [{ id, tipo, payload, intentos }], resultadosRecibidos }` (máx. 20 comandos). Ver "Cola de comandos" |
| `POST /v1/device/enroll` | Público con token de enrolamiento | Contrato SCAT: recibe `{ token, device_fingerprint, device_name }`; consume el token y responde `{ token_type, token, service }`. El token es opaco (aleatorio, solo se guarda su hash); `service.settings` trae `{ proyecto: { id, nombre, clave }, gateway: { id, nombre }, intervaloSegundos }`. Encola `SINCRONIZAR` con las terminales activas |

Cada endpoint nuevo o modificado se agrega a esta tabla en el mismo commit.

## Cola de comandos (gateways)

La API nunca llama a la Raspberry: las órdenes esperan en `dispositivo_comandos` y viajan en la
respuesta del heartbeat. El gateway las ejecuta en orden y reporta el resultado en un heartbeat posterior.

- Estados: `PENDIENTE` → `ENTREGADO` → `APLICADO` o `ERROR`; `CANCELADO` si se reemplaza o se cancela.
- Un comando nuevo reemplaza a los `PENDIENTE` de la misma terminal (por MAC) en el mismo gateway;
  un `SINCRONIZAR` reemplaza a otro pendiente. Solo viaja el estado más reciente.
- Un `ENTREGADO` sin resultado se reenvía tras `DEVICE_COMMAND_RETRY_MS` (5 min); después de
  `DEVICE_COMMAND_MAX_ATTEMPTS` entregas (5) queda en `ERROR`. El gateway debe tratar los comandos
  como idempotentes: puede recibir uno dos veces.
- `configEstado` de la terminal: `PENDIENTE` al encolar; `CONFIGURADA`, `RETIRADA` (tras
  `ELIMINAR_TERMINAL`) o `ERROR` con `configError` al cerrar. No cambia si la terminal ya tiene otro
  comando abierto, cambió de gateway o de MAC.
- `resultadosRecibidos` incluye resultados repetidos o tardíos: el gateway puede olvidarlos.
- Enrolar o re-enrolar un gateway encola `SINCRONIZAR` con sus terminales activas.
- Lo que reporta el gateway se atribuye a `Gateway <nombre>` en la auditoría.

`payload` de `CONFIGURAR_TERMINAL` y `ELIMINAR_TERMINAL`: `{ terminal: { terminalId, nombre, ip, mac, puertaId, sentido } }`;
de `SINCRONIZAR`: `{ terminales: [ ...mismo formato ] }`.

### Recinto del proyecto

Leer (`GET`) requiere cualquiera de los módulos `projects`, `scanners`, `events` o `tickets`; cambiar
requiere `projects`. Siempre con acceso al proyecto. Una terminal es el carril físico (no hay catálogo de
carriles) y los gateways no pertenecen a una puerta.

- **Zona `GENERAL`:** sin secciones ni asientos; requiere `capacidad` (entero > 0).
- **Zona `NUMERADA`** (por defecto): secciones → filas → asientos; su capacidad son sus asientos disponibles.
- **Clave** de zona (`PREF`, `GRAL`): 1–10 letras mayúsculas, números o guiones, única en el proyecto; va en el boleto y en la pantalla del scanner. Si no se envía se sugiere del nombre (`Preferente A` → `PREFER`, `PREFER2` si ya existe).
- **Color** de zona `#RRGGBB` (se guarda en mayúsculas) para el mapa y el boleto; si no se envía se asigna uno de la paleta.
- **Orden** en zonas y puertas: las nuevas van al final; se cambia con `PATCH { orden }`. Los listados vienen por `orden` y luego `nombre`.
- La base también impone la capacidad según el tipo, la clave y el color (`CHECK`), aunque se salte el API.
- **Bloquear** un asiento (`estado: false`) lo saca de venta y de la capacidad sin borrarlo.
- El resumen trae conteos; los asientos de una sección solo vienen en su mapa.

| Ruta | Resultado |
|---|---|
| `GET /proyectos/:proyectoId/recinto` | `{ resumen: { capacidad, zonas, secciones, filas, asientos, asientosBloqueados }, zonas, puertas }`. Zona: `{ id, nombre, descripcion, tipo, clave, color, orden, capacidad, estado, secciones: [{ id, nombre, estado, orden, filas, asientos, asientosDisponibles }] }`. Puerta: `{ id, nombre, descripcion, orden, estado, zonaIds, terminales }` |
| `GET /proyectos/:proyectoId/recinto/secciones/:id/mapa` | `{ seccion, zona: { id, nombre }, filas: [{ id, nombre, orden, estado, asientos: [{ id, nombre, orden, estado, conBoletos }] }] }` en orden |
| `POST /proyectos/:proyectoId/recinto/puertas` | `201` puerta. Body `{ nombre, descripcion?, estado?, zonaIds?, orden? }`; zonas de otro proyecto → `400` |
| `PATCH/DELETE /proyectos/:proyectoId/recinto/puertas/:id` | Puerta. Borrar con terminales → `409` (los boletos no guardan puerta: entran por las puertas de su zona) |
| `POST /proyectos/:proyectoId/recinto/zonas` | `201` resumen. Body `{ nombre, descripcion?, estado?, tipo?, capacidad?, clave?, color?, orden? }`. Clave repetida → `409` |
| `PATCH/DELETE /proyectos/:proyectoId/recinto/zonas/:id` | Resumen. Volver `GENERAL` una zona con secciones o clave repetida → `409` |
| `POST /proyectos/:proyectoId/recinto/zonas/:zonaId/secciones` | `201` resumen. En zona `GENERAL` → `409` |
| `PATCH/DELETE /proyectos/:proyectoId/recinto/secciones/:id` | Resumen |
| `POST /proyectos/:proyectoId/recinto/secciones/:seccionId/filas` | `201` mapa. Una fila `{ nombre, estado?, asientos? (0–500), numerarDesde? (1) }`, con sus asientos en la misma transacción |
| `POST /proyectos/:proyectoId/recinto/secciones/:seccionId/filas/generar` | `201` `{ filas, asientos, mapa }`. Body `{ filas (1–200), nomenclatura: LETRAS\|NUMEROS, inicio, prefijo?, asientosPorFila (1–500), numerarDesde }`; máximo 20 000 asientos por operación, todo o nada. Nombre de fila ya existente → `409` (nunca sobrescribe) |
| `PATCH/DELETE /proyectos/:proyectoId/recinto/filas/:id` | Mapa |
| `POST /proyectos/:proyectoId/recinto/filas/:filaId/asientos` | `201` mapa. Un asiento `{ nombre, estado? }` |
| `POST /proyectos/:proyectoId/recinto/filas/:filaId/asientos/agregar` | `201` `{ asientos, mapa }`. Body `{ cantidad, desde? }`: continúa la numeración de la fila si no hay `desde` |
| `POST /proyectos/:proyectoId/recinto/asientos/estado` | `{ actualizados }`. Body `{ ids, estado }` (bloquear o desbloquear varios) |
| `POST /proyectos/:proyectoId/recinto/asientos/eliminar` | `{ eliminados }`. Body `{ ids }`; si alguno tiene boletos no se borra ninguno → `409` |
| `PATCH/DELETE /proyectos/:proyectoId/recinto/asientos/:id` | Modifica o elimina un asiento |

Un id de otro proyecto responde `404`. Borrar baja en cascada, pero se rechaza con `409` si algo debajo
tiene boletos (desactívalo en su lugar); nombres repetidos dentro de su padre también → `409`.

## Seguridad de los gateways (`/api/v1`)

- **Solo HTTPS en producción.** El token operativo viaja en cada llamada; detrás de un proxy, configurar `TRUST_PROXY` para que los límites usen la IP real.
- **Token de enrolamiento:** aleatorio de 256 bits, de un solo uso, vence en 1/24/168 horas y solo lo genera un usuario con módulo `scanners` y acceso al proyecto.
- **Token operativo:** aleatorio de 256 bits; la API solo guarda su SHA-256. Deja de servir al desactivar el gateway, al re-enrolarlo, al vencer el enrolamiento o con `revocar-enrolamiento`.
- **Huella del dispositivo:** cada llamada autenticada envía `X-Device-Fingerprint` con la huella del enrolamiento (comparación en tiempo constante). Sin ella → `401`; distinta → `401` y evento `ALERTA_SEGURIDAD` (`motivo: HUELLA_DISTINTA`). SCAT debe derivarla del hardware (número de serie del CPU) para que una SD clonada en otra placa no sirva.
- **Uso simultáneo:** si el gateway reporta desde otra IP de origen mientras seguía en línea → `ALERTA_SEGURIDAD` (`motivo: IP_ORIGEN_SIMULTANEA`, `ipAnterior`, `ipNueva`). Máximo una alerta cada 10 minutos por gateway.
- **Límite de intentos fallidos por IP** (15 min): 10 en `POST /v1/device/enroll` (cuentan `400`, `401`, `403`) y 20 en las rutas con token (`401`, `403`); después `429` con `Retry-After`. Las llamadas válidas nunca cuentan.

