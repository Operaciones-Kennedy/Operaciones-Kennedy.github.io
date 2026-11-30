// Pantallas grandes (monitores 2K/4K a escala 100 %): todo crece en proporción y usa el ancho.
import { launch, open, check, sinErrores } from './harness.mjs';
const b = await launch();
const medir = async (ancho) => {
  const p = await open(b, { setup: `(() => { window.__fakeParams = { email: 'jefe@prueba.cl', admins: ['jefe@prueba.cl'], seed: [] }; })()`, width: ancho, height: Math.round(ancho * 0.45) });
  await p.waitForTimeout(600);
  const m = await p.evaluate(() => {
    const sb = document.querySelector('.sidebar').getBoundingClientRect();
    const main = document.querySelector('main.content').getBoundingClientRect();
    return { zoom: +getComputedStyle(document.documentElement).zoom, vh: innerHeight, vw: innerWidth, sideH: Math.round(sb.height), usado: Math.round(sb.width + main.width), scrollX: document.documentElement.scrollWidth > innerWidth + 1 };
  });
  return { p, m };
};
console.log('Notebook (1280 px)');
{ const { p, m } = await medir(1280); check('sin zoom', m.zoom === 1, JSON.stringify(m)); sinErrores(p); await p.context().close(); }
for (const ancho of [1920, 2560, 3840]) {
  console.log('Monitor de ' + ancho + ' px');
  const { p, m } = await medir(ancho);
  check('agranda todo', m.zoom > 1, JSON.stringify(m));
  check('el menú lateral calza justo en la pantalla', Math.abs(m.sideH - m.vh) <= 2, JSON.stringify(m));
  check('la Ruta del día usa todo el ancho', m.usado >= m.vw - 4, JSON.stringify(m));
  check('sin barra de desplazamiento horizontal', !m.scrollX);
  sinErrores(p);
  await p.context().close();
}
await b.close();
