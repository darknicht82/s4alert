# `release/llaves/` — llaves de firma (PRIVADO)

Esta carpeta es **privada** y no debe compartirse, subirse a ningún servidor ni incluirse en un ZIP de distribución.

- `S4Alert.pem`: llave privada RSA 2048 (PKCS#8) que firma `release/ti/S4Alert-<versión>.crx`.
- `S4Alert.pub.pem`: llave pública (SPKI) usada para derivar el ID de la extensión (`release/ti/extension-id.txt`) y verificar la firma.

## Reglas

1. **Respáldala en un lugar seguro** (gestor de secretos o medio cifrado). Si se pierde, no podrás publicar actualizaciones que conserven el ID de extensión: habría que generar otra llave, obtener un ID nuevo y volver a configurar la política en los equipos.
2. **No la rotes en cada versión.** Todas las versiones deben firmarse con la misma llave para que Chrome acepte las actualizaciones del mismo ID.
3. **No la subas al servidor web.** En el servidor solo van `S4Alert-<versión>.crx` y `update.xml` (y la política donde corresponda).
4. Si sospechas que se filtró, genera una llave nueva (borra o mueve la actual y ejecuta `npm run pack:ti`), actualiza la política con el ID nuevo y retira el ID anterior de la política.

El script `scripts/pack-ti.mjs` reutiliza `S4Alert.pem` si ya existe; solo genera un par nuevo cuando no encuentra la llave.
