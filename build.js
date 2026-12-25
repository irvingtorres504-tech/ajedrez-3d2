/* Genera public/index.html (para el servidor) y juego-3d.html (se abre con doble clic). */
const fs = require('fs');
const path = require('path');
const js = require('esbuild').buildSync({ entryPoints: [path.join(__dirname, 'src/app.js')], bundle: true, minify: true, format: 'iife', write: false, legalComments: 'inline' })
  .outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const page = fs.readFileSync(path.join(__dirname, 'src/page.html'), 'utf8');
const make = online => page.replace('<!--SCRIPTS-->', () => '<script>window.C3D_ONLINE=' + online + '</script>\n<script>' + js + '</script>');
fs.mkdirSync(path.join(__dirname, 'public'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'public/index.html'), make(1));
fs.writeFileSync(path.join(__dirname, 'juego-3d.html'), make(0));
