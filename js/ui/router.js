/**
 * Router · gestor de navegação entre páginas.
 *
 * As páginas são módulos com função `render(container, params?)` exportada.
 * O router mantém o estado atual e desmonta a página anterior antes de
 * montar a nova. As páginas podem registar callbacks de limpeza.
 */

import * as auth from '../auth/local-auth.js';
import { APP_VERSION } from '../version.js';
import * as shell from './shell.js';

const routes = new Map();
let currentRoute = null;
let currentCleanup = null;

/**
 * Regista uma rota.
 * @param {string} path - identificador (ex: 'admin/home', 'condomino/recibos')
 * @param {Object|Function} module - módulo com `render(container, params?)` (ou função que o importa · v03.01)
 * @param {Object} opts - { requiresAuth: 'admin' | 'condomino' | null }
 */
export function register(path, module, opts = {}) {
  routes.set(path, { module, opts });
}

/**
 * Navega para uma rota. Aborta se a rota requer auth que não temos.
 * @param {string} path
 * @param {Object} params - parâmetros a passar ao render
 */
export async function navigate(path, params = {}) {
  const route = routes.get(path);
  if (!route) {
    console.error(`[router] Rota desconhecida: ${path}`);
    return;
  }

  // v03.01 · páginas carregadas só quando são abertas (a rota guarda uma função de import)
  if (typeof route.module === 'function') {
    try { route.module = await route.module(); }
    catch (e) {
      console.error(`[router] não foi possível carregar ${path}:`, e);
      document.getElementById('app-root').innerHTML = `<div style="padding:40px;text-align:center"><h2>Sem ligação</h2><p>Não foi possível abrir esta página. Verifique a ligação à internet.</p><button onclick="location.reload()">Tentar outra vez</button></div>`;
      return;
    }
  }

  // Auth check
  const required = route.opts.requiresAuth;
  if (required === 'admin' && !auth.isAdmin()) {
    console.warn(`[router] ${path} requer admin, a redirecionar para login.`);
    return navigate('login');
  }
  if (required === 'condomino' && !auth.isCondomino()) {
    console.warn(`[router] ${path} requer condomino, a redirecionar para login.`);
    return navigate('login');
  }

  // v2.28.42 · regra 2: troca de password obrigatória antes de qualquer outra página
  const sess = auth.getSession?.();
  if (sess?.role === 'condomino' && (sess.mustChangePassword || sess.aguardaAtivacao) && path !== 'condomino/password') {
    return navigate('condomino/password');
  }

  // Cleanup da rota anterior
  if (currentCleanup) {
    try { currentCleanup(); } catch (e) { console.warn('[router] cleanup erro:', e); }
    currentCleanup = null;
  }

  // Render
  const container = document.getElementById('app-root');
  container.innerHTML = '';

  try {
    const result = await route.module.render(container, params);
    currentRoute = path;
    currentCleanup = (typeof result === 'function') ? result
                     : (route.module.cleanup || null);
    // Mostrar a versão na barra azul (header) de qualquer página · fonte única em version.js
    try {
      const header = container.querySelector('.header');
      if (header && !header.querySelector('.app-version')) {
        if (getComputedStyle(header).position === 'static') header.style.position = 'relative';
        const v = document.createElement('span');
        v.className = 'app-version';
        v.textContent = APP_VERSION;
        v.style.cssText = 'position:absolute;right:14px;bottom:6px;font-size:10px;font-weight:600;letter-spacing:.3px;color:rgba(255,255,255,.65);pointer-events:none;z-index:5';
        header.appendChild(v);
      }
    } catch (_) {}
    try { shell.aplicar(path, container); } catch (e) { console.warn('[router] moldura V3:', e); }   // v03.01
    // Atualizar URL hash para deep linking (sem reload)
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, '', '#' + path);
    }
    container.scrollTo?.(0, 0);
  } catch (e) {
    console.error(`[router] erro a renderizar ${path}:`, e);
    container.innerHTML = `<div style="padding:40px;text-align:center">
      <h2>Erro</h2><p>${e.message}</p>
      <button onclick="location.reload()">Recarregar</button>
    </div>`;
  }
}

export function getCurrentRoute() { return currentRoute; }

/**
 * Roteia consoante o estado de auth.
 */
export function routeByAuthState() {
  const session = auth.getSession();
  if (!session) return navigate('login');
  if (session.role === 'admin') return navigate('admin/home');
  if (session.role === 'condomino') return navigate('condomino/home');
}
