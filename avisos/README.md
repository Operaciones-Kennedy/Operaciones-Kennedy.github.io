# Avisos por correo

El script hace dos cosas:

1. **Avisos al momento** (cada 10 minutos): cada novedad se avisa una sola vez.
2. **Correo diario** (8:00): un resumen de lo que tienes que gestionar.

## Avisos al momento

| Qué pasó | A quién le llega |
|---|---|
| Entregado (con link a la foto) | a la agencia, **contigo en copia** |
| No entregado (con el motivo) | a la agencia con copia a ti; si no es de una agencia, solo a ti |
| Le propones otra fecha | a la agencia, contigo en copia |
| Solicitud programada o reprogramada | a la agencia, contigo en copia |
| Solicitud rechazada | a la agencia, contigo en copia |
| Una agencia pide, acepta, propone otra fecha o cancela | a ti |

«La agencia» es quien pidió la solicitud en Ruteka **más** los **Correos para avisos** de la solicitud. Ese campo sirve para las agencias que no usan Ruteka (WIIN, AZERTA, Comités…): al cargar su pedido escribes el correo de su contacto, o varios separados por coma. También se puede agregar o cambiar después, en la tarjeta de la solicitud. Si cargas tú una solicitud sin correos para avisos, el aviso te llega solo a ti.

Solo se avisa lo que pase **después de instalarlo**; lo antiguo no se reenvía.

### Modo prueba (viene activado)

Mientras la propiedad `MODO_PRUEBA` sea `SI`, **ningún correo sale a las agencias**: todos te llegan solo a ti, con el asunto «[Prueba · iría a correo@agencia.cl] …» para que veas a quién le habría llegado. Cuando estés conforme, en **Propiedades del script** cambia `MODO_PRUEBA` a `NO`.

## Correo diario

Cada día hábil, a las 8:00 (hora de Chile), Ruteka te manda un correo con lo que tienes que gestionar:

- los recordatorios de **Mi agenda** de hoy y los atrasados, y los de los próximos 3 días;
- las solicitudes que esperan tu respuesta;
- los despachos de la ruta de hoy (y cuántos son directo Andina o retira directo);
- los pagos pendientes al transportista: monto, cuántos no tienen N° de factura y el más antiguo.

Lo envía un script de Google (Apps Script) que vive en la cuenta de Gmail que envía los avisos. Es gratis y no necesita cambiar el plan de Firebase. Tu correo y las claves **no** van en el repositorio (es público): se guardan dentro del script.

## Instalación (una vez, unos 10 minutos)

### 1. Crea el usuario con el que el script lee Ruteka

1. Entra a la [consola de Firebase](https://console.firebase.google.com/) → proyecto **ruteka-f1c53** → **Authentication** → **Usuarios** → **Agregar usuario**.
2. Correo: el de la cuenta que envía (por ejemplo `avisosruteka@gmail.com`). Contraseña: una nueva, larga, que no uses en otro lado.

Ese usuario solo lee los datos; no es administrador.

### 2. Crea el script en la cuenta que envía

1. Entra a Gmail con la cuenta que envía y abre [script.google.com](https://script.google.com/) → **Nuevo proyecto**. Ponle de nombre «Avisos Ruteka».
2. Borra lo que trae el editor y pega todo el contenido de [`correo-diario.gs`](correo-diario.gs). Guarda (ícono de disquete).
3. Ve a **Configuración del proyecto** (engranaje) → **Propiedades del script** → **Agregar propiedad** y crea estas tres:

   | Propiedad | Valor |
   |---|---|
   | `PARA` | el correo que recibe los avisos |
   | `RUTEKA_EMAIL` | el usuario del paso 1 |
   | `RUTEKA_CLAVE` | su contraseña |

### 3. Prueba y deja programado

1. Vuelve al editor, elige la función **`probarAvisos`** en la barra de arriba y toca **Ejecutar**: te llega un ejemplo de cada aviso (entregado, no entregado, otra fecha, programado). La primera vez Google pide permisos («Revisar permisos» → elige la cuenta → «Configuración avanzada» → «Ir a Avisos Ruteka» → **Permitir**).
2. Revisa que llegó el correo. Si cae en **Spam** o **Correo no deseado**, márcalo como «No es spam» y agrega la cuenta que envía a tus contactos.
3. (Opcional) Ejecuta **`probarAhora`** para ver el correo diario.
4. Elige la función **`instalarTodo`** y toca **Ejecutar**. Desde ahí los avisos salen solos cada 10 minutos (en modo prueba) y el resumen cada día hábil a las 8:00.

Para cambiar la hora del resumen, edita `HORA_AVISO` al inicio del script y vuelve a ejecutar `instalarTodo`.

## Si algo falla

- En el editor, **Ejecuciones** (ícono de lista) muestra cada envío y el error si lo hubo.
- «No se pudo entrar a Ruteka»: revisa `RUTEKA_EMAIL` y `RUTEKA_CLAVE`, y que el usuario exista en Authentication.
- «Error al leer…» con «PERMISSION_DENIED»: el usuario no tiene correo o las reglas de Firestore no le permiten leer; revisa que esté creado con correo y contraseña.
