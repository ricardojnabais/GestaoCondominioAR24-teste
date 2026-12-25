/**
 * v03.01 · Separadores entre páginas irmãs (páginas juntas no menu).
 * Ex.: "Planos e acordos" = admin/planos + admin/acordos; "Despesas" = admin/despesas + admin/despesas-mensal.
 * Insere a barra de separadores logo a seguir ao cabeçalho da página (.page-header).
 */
import * as router from './router.js';
import { escHtml } from '../utils/html.js';

export const TITULOS = { planos: 'Planos e acordos', despesas: 'Despesas' };

export const GRUPOS = {
  planos: [
    { route: 'admin/planos', label: 'Planos de obras' },
    { route: 'admin/acordos', label: 'Acordos de pagamento' },
  ],
  despesas: [
    { route: 'admin/despesas', label: 'Despesas e notas de crédito' },
    { route: 'admin/despesas-mensal', label: 'Mapa mensal' },
  ],
};

export function montar(container, grupo, atual) {
  const itens = GRUPOS[grupo];
  const cab = container?.querySelector('.page-header');
  if (!itens || !cab || container.querySelector('.sep-pag')) return;
  const nav = document.createElement('nav');
  nav.className = 'sep-pag';
  nav.setAttribute('aria-label', 'Secções');
  nav.innerHTML = itens.map(i => `<button type="button" class="sep-pag-b ${i.route === atual ? 'on' : ''}" ${i.route === atual ? 'aria-current="page"' : ''} data-r="${escHtml(i.route)}">${escHtml(i.label)}</button>`).join('');
  cab.insertAdjacentElement('afterend', nav);
  container.querySelector('main')?.classList.add(`pg-${grupo}`);
  const h1 = cab.querySelector('h1');
  if (h1 && TITULOS[grupo]) h1.textContent = TITULOS[grupo];   // o mesmo título nos dois separadores
  nav.querySelectorAll('.sep-pag-b').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.r !== atual) router.navigate(b.dataset.r);
  }));
}
