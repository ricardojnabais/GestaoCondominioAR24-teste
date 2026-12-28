/**
 * App bootstrap. Inicializa store, auth, router e regista todas as rotas.
 *
 * Versão de teste · localStorage. Para migrar para Firebase no futuro:
 *  1. Substituir imports de `./store/local-store.js` → `./store/firestore-store.js`
 *  2. Substituir `./auth/local-auth.js` → `./auth/firebase-auth.js`
 *  3. Manter o resto da app intocado (mesma API).
 */

import './utils/data-simulada.js';   // v2.15 · TEM de ser o 1.º import (só ativo no site de teste)
import * as auth from './auth/local-auth.js';
import * as store from './store/local-store.js';
import * as router from './ui/router.js';
import { seedIfEmpty } from './store/seed-data.js';
import { mountIconSprite } from './ui/icons.js';

import * as loginPage from './ui/login.js';
const adminHome = () => import('./ui/admin/home.js');   // v03.01 · carregada só quando a página abre
const adminRecibos = () => import('./ui/admin/recibos.js');   // v03.01 · carregada só quando a página abre
const adminQuotas = () => import('./ui/admin/quotas.js');   // v03.01 · carregada só quando a página abre
const adminBanco = () => import('./ui/admin/banco.js');   // v03.01 · carregada só quando a página abre
const adminDespesas = () => import('./ui/admin/despesas.js');   // v03.01 · carregada só quando a página abre
const adminRubricas = () => import('./ui/admin/rubricas.js');   // v03.01 · carregada só quando a página abre
const adminAvisos = () => import('./ui/admin/avisos.js');   // v03.01 · carregada só quando a página abre
const adminPlanos = () => import('./ui/admin/planos.js');   // v03.01 · carregada só quando a página abre
const adminAnalise = () => import('./ui/admin/analise.js');   // v03.01 · carregada só quando a página abre
const adminOrcamento = () => import('./ui/admin/orcamento.js');   // v03.01 · carregada só quando a página abre
const adminDefinicoesDados = () => import('./ui/admin/definicoes-condominio.js');
const paginaAjuda = () => import('./ui/ajuda.js');   // v03.03 · assistente de ajuda (admin e condómino)   // v03.01 · carregada só quando a página abre
const adminComunicacoes = () => import('./ui/admin/comunicacoes.js');   // v03.01 · carregada só quando a página abre
const adminCondominos = () => import('./ui/admin/condominos.js');   // v03.01 · carregada só quando a página abre
const adminImportarDados = () => import('./ui/admin/importar-dados.js');   // v03.01 · carregada só quando a página abre
const adminDespesasMensal = () => import('./ui/admin/despesas-mensal.js');   // v03.01 · carregada só quando a página abre
const adminManutencao = () => import('./ui/admin/manutencao.js');   // v03.01 · carregada só quando a página abre
const condominoHome = () => import('./ui/condomino/home.js');   // v03.01 · carregada só quando a página abre
const condominoConta = () => import('./ui/condomino/conta.js');   // v03.01 · carregada só quando a página abre
const condominoContas = () => import('./ui/condomino/contas-condominio.js');   // v03.01 · carregada só quando a página abre
const condominoComunicacoes = () => import('./ui/condomino/comunicacoes.js');   // v03.01 · carregada só quando a página abre
const condominoDados = () => import('./ui/condomino/dados.js');   // v03.01 · carregada só quando a página abre
import * as drawer from './ui/drawer.js';
import * as authMod from './auth/local-auth.js';
const adminDeclaracoes = () => import('./ui/admin/declaracoes.js');   // v03.01 · carregada só quando a página abre
const adminSimulador = () => import('./ui/admin/simulador.js');   // v03.01 · carregada só quando a página abre
const adminReunioes = () => import('./ui/admin/reunioes.js');   // v03.01 · carregada só quando a página abre
const adminAcordos = () => import('./ui/admin/acordos.js');   // v03.01 · carregada só quando a página abre
const condominoPassword = () => import('./ui/condomino/password.js');   // v03.01 · carregada só quando a página abre
const adminSeguros = () => import('./ui/admin/seguros.js');   // v03.01 · carregada só quando a página abre
const condominoAssembleia = () => import('./ui/condomino/assembleia.js');   // v03.01 · carregada só quando a página abre
const adminReuniao = () => import('./ui/admin/reuniao.js');   // v03.01 · carregada só quando a página abre
const adminFecho = () => import('./ui/admin/fecho.js');   // v03.01 · carregada só quando a página abre

// ─── Bootstrap ────────────────────────────────────────────

async function main() {
  console.log('[app] Gestão do Condomínio AR24 · v03.03 · produção');
  console.log('[app] Backend: Firestore (Via B · login seguro + RGPD)');

  // 1. Montar SVG sprite (ícones disponíveis para toda a app)
  mountIconSprite();

  // 2. Seed inicial · APENAS em modo localStorage.
  //    Em Firestore, os dados já estão na cloud · nunca fazer seed
  //    (evita popular a cloud com dados de teste num device novo).
  if (store.getBackend() === 'firestore') {
    console.log('[seed] Backend Firestore · seed ignorado (dados na cloud).');
  } else {
    await seedIfEmpty();
  }

  // 3. Inicializar auth
  await auth.initAuth();

  // 3.1 Sincronizar Firebase Auth (admin Google) com sessão local
  try {
    const firebaseAuth = await import('./auth/firebase-auth.js');
    if (firebaseAuth.isFirebaseAvailable()) {
      firebaseAuth.onAuthStateChanged((fbUser) => {
        const session = auth.getSession();
        // Se admin estava logado via Firebase mas Firebase perdeu sessão · logout local
        if (session?.role === 'admin' && session?.firebaseUid && !fbUser) {
          console.log('[Auth] Firebase perdeu sessão · logout local');
          auth.logout();
          router.navigate('login');
        }
      });
    }
  } catch (e) { console.warn('Firebase auth sync:', e); }

  // 4. Registar rotas
  router.register('login', loginPage);
  router.register('admin/home', adminHome, { requiresAuth: 'admin' });
  router.register('condomino/home',         condominoHome,         { requiresAuth: 'condomino' });
  router.register('condomino/conta',        condominoConta,        { requiresAuth: 'condomino' });
  router.register('condomino/contas',       condominoContas,       { requiresAuth: 'condomino' });
  router.register('condomino/password',     condominoPassword,     { requiresAuth: 'condomino' });   // v2.28.42 · troca obrigatória
  router.register('condomino/dados',        condominoDados,        { requiresAuth: 'condomino' });

  // Rotas reais (Fase 2 + 3a + 4 · comunicações)
  router.register('admin/recibos',         adminRecibos,         { requiresAuth: 'admin' });
  router.register('admin/quotas',          adminQuotas,          { requiresAuth: 'admin' });
  router.register('admin/banco',           adminBanco,           { requiresAuth: 'admin' });
  router.register('admin/despesas',        adminDespesas,        { requiresAuth: 'admin' });
  router.register('admin/rubricas',        adminRubricas,        { requiresAuth: 'admin' });
  router.register('admin/avisos',          adminAvisos,          { requiresAuth: 'admin' });
  router.register('admin/declaracoes',     adminDeclaracoes,     { requiresAuth: 'admin' });
  router.register('admin/simulador',       adminSimulador,       { requiresAuth: 'admin' });   // v2.28.42
  router.register('admin/reunioes',        adminReunioes,        { requiresAuth: 'admin' });   // v2.28.42
  router.register('admin/seguros',         adminSeguros,         { requiresAuth: 'admin' });   // v2.28.42
  router.register('admin/acordos',         adminAcordos,         { requiresAuth: 'admin' });   // v2.28.42
  router.register('condomino/assembleia',   condominoAssembleia,  { requiresAuth: 'condomino' });   // v2.28.42
  router.register('admin/planos',          adminPlanos,          { requiresAuth: 'admin' });
  router.register('admin/analise',         adminAnalise,         { requiresAuth: 'admin' });
  router.register('admin/orcamento',       adminOrcamento,       { requiresAuth: 'admin' });
  router.register('admin/definicoes-dados', adminDefinicoesDados, { requiresAuth: 'admin' });
  router.register('admin/comunicacoes',    adminComunicacoes,    { requiresAuth: 'admin' });
  router.register('admin/manutencao',       adminManutencao,      { requiresAuth: 'admin' });
  router.register('admin/condominos',      adminCondominos,      { requiresAuth: 'admin' });
  router.register('admin/importar-dados',  adminImportarDados,   { requiresAuth: 'admin' });
  router.register('admin/despesas-mensal', adminDespesasMensal,  { requiresAuth: 'admin' });
  router.register('admin/reuniao',         adminReuniao,         { requiresAuth: 'admin' });  // v2.12
  router.register('admin/fecho',           adminFecho,           { requiresAuth: 'admin' });  // v2.15

  router.register('condomino/comunicacoes', condominoComunicacoes, { requiresAuth: 'condomino' });
  router.register('admin/ajuda', paginaAjuda, { requiresAuth: 'admin' });
  router.register('condomino/ajuda', paginaAjuda, { requiresAuth: 'condomino' });

  // 5. Rota inicial
  // Se há hash na URL e está autenticado, vai para esse hash; senão para login.
  const hash = window.location.hash.slice(1);
  if (hash && auth.isAuthenticated()) {
    router.navigate(hash);
  } else {
    router.routeByAuthState();
  }

  // 6. Reagir a mudanças de auth (logout, etc.)
  auth.onAuthChange((session) => {
    if (!session && router.getCurrentRoute() !== 'login') {
      router.navigate('login');
    }
  });

  // 7. Interceção global do botão hamburger · abre o drawer
  // (substitui o comportamento antigo de "voltar à home")
  document.body.addEventListener('click', (e) => {
    const btn = e.target.closest('.btn-hamburger');
    if (!btn) return;
    const session = authMod.getSession();
    if (!session) return;
    // Cancelar handlers locais que possam estar a tentar navegar
    e.preventDefault();
    e.stopImmediatePropagation();
    drawer.open(session.role);
  }, true);  // capture phase · corre antes dos handlers locais
}

// Arrancar quando DOM estiver pronto
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', main);
} else {
  main();
}

// ─── Registar Service Worker (PWA installable) ───────────────
if ('serviceWorker' in navigator) {
  // v2.23 · atualização garantida: há telemóveis que ficavam semanas numa versão antiga
  // (ex.: separador do Chrome restaurado sem recarregar → v2.11 no ecrã de login).
  //  - updateViaCache 'none': o browser nunca usa cache HTTP para verificar o sw.js
  //  - verifica nova versão ao abrir e sempre que a app volta a ficar visível
  //  - quando a nova versão assume o controlo, recarrega UMA vez (não na 1.ª instalação)
  const tinhaControlador = !!navigator.serviceWorker.controller;
  let recarregado = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControlador || recarregado) return;
    recarregado = true;
    window.location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        console.log('[app] Service Worker registado, scope:', reg.scope);
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch((err) => {
        console.warn('[app] Service Worker não registou:', err);
      });
  });
}

// Error handler global
window.addEventListener('error', (e) => {
  console.error('[app] erro global:', e.error || e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[app] promise rejeitada:', e.reason);
});
