# Ajedrez 3D (online)

Tres modos: **1 contra 1** (tablero clásico 8x8), **2 contra 2** (Rojo + Amarillo contra Azul + Verde) y **todos contra todos** (4 jugadores, por puntos). Cada lugar puede ser una persona o un bot.

## Jugar sin instalar nada
Abre `juego-3d.html` con doble clic (juego local en la misma pantalla y contra bots).

## Jugar online en tu computadora
    npm install
    npm start
Abre http://localhost:3000 > Jugar online > elige el modo > Crear una sala > Copiar link.

## Publicar en Render (gratis)
1. Sube el contenido de esta carpeta a GitHub (sin node_modules).
2. En render.com: New > Web Service > conecta el repositorio.
3. Runtime: Node. Build Command: `npm install --omit=dev`. Start Command: `npm start`. Plan: Free.

El plan gratis duerme el servicio tras ~15 min sin visitas y las salas (guardadas en memoria) se pierden.

## Si cambias el código
`engine.js` = reglas y bots. `src/` = pantalla y 3D. Después de editar, ejecuta `npm run build` para regenerar `public/index.html` y `juego-3d.html`.
