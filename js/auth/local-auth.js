/**
 * LocalAuth · autenticação local (admin Firebase Google + condómino email/password).
 *
 * Estados possíveis:
 *  - admin:    operador autenticado via Firebase Auth Google Sign-In
 *  - condomino: condómino autenticado pelo seu email + password
 *  - null:     sem sessão
 *
 * SEGURANÇA · PASSWORDS:
 * As passwords dos condóminos são guardadas como HASH PBKDF2-SHA256 (100k iter)
 * com salt único de 16 bytes (ver password-hash.js). Texto plano NUNCA é persistido.
 * Documentos legacy com `password` em texto plano são auto-migrados para hash
 * no primeiro login bem-sucedido. Há também migração em massa disponível ao admin
 * em Definições → Importar Dados → "Migrar passwords antigas para hash".
 */

import * as store from '../store/local-store.js';

const SESSION_KEY = 'ar24:session';

let currentSession = null;
const sessionListeners = new Set();

// ─── inicialização ────────────────────────────────────────

/**
 * Carrega sessão guardada (se existir) e notifica listeners.
 */
export async function initAuth() {
  const raw = sessionStorage.getItem(SESSION_KEY);
  if (raw) {
    try {
      currentSession = JSON.parse(raw);
    } catch (e) {
      sessionStorage.removeItem(SESSION_KEY);
    }
  }
  notifyListeners();
}

// ─── login admin ──────────────────────────────────────────

/**
 * Login admin. Suporta 2 modos:
 *  - Modo legacy (sem Firebase): operatorName + nada · valida contra whitelist local
 *  - Modo Firebase: { firebaseUser, operatorName } · firebaseUser já validado via Google Sign-In
 *
 * @param {string|object} operatorOrPayload
 */
export async function loginAdmin(operatorOrPayload) {
  let operatorName, email, firebaseUid = null, photoURL = null;

  if (typeof operatorOrPayload === 'object' && operatorOrPayload.firebaseUser) {
    // Modo Firebase · user já autenticado, só falta seleccionar operador
    operatorName = operatorOrPayload.operatorName;
    email = operatorOrPayload.firebaseUser.email;
    firebaseUid = operatorOrPayload.firebaseUser.uid;
    photoURL = operatorOrPayload.firebaseUser.photoURL || null;
  } else {
    // Modo legacy · só operatorName
    operatorName = operatorOrPayload;
    const meta = await store.getDoc('meta', 'config');
    email = meta?.administracao?.emailContaCondominio || '';
  }

  // Validar operatorName contra whitelist da app.
  // v2.24.1 · ler do servidor (já autenticado pelo Google): o cache foi criado no ecrã
  // de entrada, antes do login, e pode não ter o meta/config.
  let meta = null;
  try { meta = await store.lerDocDireto('meta', 'config'); } catch (e) { console.warn('[auth] meta direto:', e); }
  if (!meta) meta = await store.getDoc('meta', 'config');
  if (!meta || !meta.administracao?.nomes?.includes(operatorName)) {
    throw new Error(`Operador "${operatorName}" não autorizado.`);
  }

  setSession({
    role: 'admin',
    operatorName,
    email,
    firebaseUid,
    photoURL,
    loginAt: Date.now()
  });
}

// ─── login condómino ──────────────────────────────────────

// ─── Bloco 1 · login do condómino via Firebase Auth ───────
/**
 * Cria a sessão de condómino a partir do resultado do Firebase Auth.
 * Chamada pelo login.js DEPOIS de firebaseAuth.signInCondomino() ter
 * validado a password e devolvido o tenantId (vindo do custom claim).
 *
 * A password JÁ foi validada pelo Firebase · aqui só montamos a sessão
 * (idêntica à da via antiga, para que os 60+ ficheiros da app não notem
 * diferença) e tratamos o mustChangePassword.
 *
 * O mustChangePassword é lido do tenant (campo opcional). Mantemos o
 * comportamento: password inicial = NIF, condómino muda no 1.º acesso.
 *
 * @param {{uid, email, tenantId, role}} fb - resultado de signInCondomino
 */
export async function loginCondominoFirebase(fb) {
  if (!fb || fb.role !== 'condomino' || !fb.tenantId) {
    throw new Error('Dados de login inválidos.');
  }

  // Buscar o tenant para nome/fração (e flag de mudança de password).
  // v2.23 · leitura DIRETA ao servidor: o cache foi criado no ecrã de login, ainda sem
  // sessão, e não tem o tenant → era a causa do "Fração não encontrada" em telemóveis/PCs
  // onde nunca tinha havido login de administrador.
  let tenant = null;
  try { tenant = await store.lerDocDireto('tenants', fb.tenantId); }
  catch (e) { console.warn('[auth] leitura direta do tenant falhou:', e); }
  if (!tenant) tenant = await store.getDoc('tenants', fb.tenantId);
  if (!tenant) {
    throw new Error('Fração não encontrada para esta conta. Contacta o administrador.');
  }

  // v2.28.42 · regra 2: a troca obrigatória vem da claim (servidor), não do tenant.
  // Se o condómino já mudou depois de a password inicial ter sido definida, fica
  // à espera que a administração ative o acesso (o script retira a claim).
  const claimTroca = !!fb.mustChangePassword;
  const jaMudou = claimTroca && Number(tenant.passwordAlteradaEm || 0) > Number(fb.pwdDefinidaEm || 0);
  const mustChange = claimTroca && !jaMudou;
  const aguardaAtivacao = claimTroca && jaMudou;

  setSession({
    role: 'condomino',
    firebaseUid: fb.uid,
    tenantId: fb.tenantId,
    tenantName: tenant.name,
    fraction: tenant.fraction,
    email: fb.email,
    mustChangePassword: mustChange,
    aguardaAtivacao,
    loginAt: Date.now()
  });

  // Registar o último acesso no próprio tenant (campo não-sensível · as regras
  // deixam o condómino atualizar o seu doc desde que não mexa em nif/email/etc).
  // Best-effort: se falhar, não bloqueia o login.
  try {
    tenant.ultimoLoginEm = Date.now();
    await store.setDoc('tenants', tenant);
  } catch (e) {
    console.warn('[login] não foi possível registar ultimoLoginEm:', e?.message || e);
  }

  return currentSession;
}

// ─── criação de utilizador (pelo admin) ───────────────────

/**
 * Condómino muda a sua própria password.
 */
export async function changeOwnPassword(currentPassword, newPassword) {
  if (currentSession?.role !== 'condomino') {
    throw new Error('Acessível apenas a condóminos autenticados.');
  }
  if (!newPassword || newPassword.length < 10) {
    throw new Error('A nova password tem de ter pelo menos 10 caracteres.');
  }

  // ── Via B · se a sessão é Firebase (login novo), muda a password no Firebase Auth ──
  if (currentSession?.firebaseUid) {
    const { changeCondominoPassword } = await import('./firebase-auth.js');
    await changeCondominoPassword(currentPassword, newPassword);
    // v2.28.42 · registar a data da troca (campo permitido pelas regras) para o script ativar
    try { await store.atualizarCampo('tenants', currentSession.tenantId, ['passwordAlteradaEm'], Date.now()); }
    catch (e) { console.warn('[auth] registar troca de password:', e?.code || e); }
    const { claimTrocaPendente } = await import('./firebase-auth.js');
    currentSession.mustChangePassword = false;
    currentSession.aguardaAtivacao = await claimTrocaPendente();
    saveSession();
    return;
  }

  // ── Fallback · sessão antiga (coleção users) · mantém comportamento legacy ──
  const user = await store.getDoc('users', currentSession.userId);
  if (!user) throw new Error('Utilizador não encontrado.');

  // Validar password atual (hash ou legacy)
  let ok = false;
  if (user.passwordHash && user.passwordSalt) {
    const { verifyPassword } = await import('./password-hash.js');
    ok = await verifyPassword(currentPassword, {
      hash: user.passwordHash, salt: user.passwordSalt, algo: user.passwordAlgo
    });
  } else if (user.password !== undefined) {
    ok = (user.password === currentPassword);
  }
  if (!ok) throw new Error('Password atual incorreta.');

  // Guardar nova password como hash
  const { hashPassword } = await import('./password-hash.js');
  const { hash, salt, algo } = await hashPassword(newPassword);
  user.passwordHash = hash;
  user.passwordSalt = salt;
  user.passwordAlgo = algo;
  delete user.password;
  delete user.passwordPlain;
  user.mustChangePassword = false;
  user.passwordPrecisaReset = false;
  user.passwordChangedAt = Date.now();
  await store.setDoc('users', user);
  currentSession.mustChangePassword = false;
  saveSession();
}

// ─── logout ───────────────────────────────────────────────

export async function logout() {
  // Se foi sessão Firebase Admin, fazer signOut do Firebase
  if (currentSession?.role === 'admin' && currentSession?.firebaseUid) {
    try {
      const { signOutAdmin } = await import('./firebase-auth.js');
      await signOutAdmin();
    } catch (e) { console.warn('signOut firebase:', e); }
  }
  currentSession = null;
  sessionStorage.removeItem(SESSION_KEY);
  notifyListeners();

  // Bloco 3 · o store subscreveu de forma diferente consoante o utilizador
  // (condómino = filtrado). Para não deixar cache "preso" do utilizador anterior,
  // recarregamos a página no logout · o próximo login arranca do zero, limpo.
  try {
    window.location.hash = 'login';
    window.location.reload();
  } catch (e) { /* ambiente sem window · ignora */ }
}

// ─── sessão atual ─────────────────────────────────────────

export function getSession() {
  return currentSession;
}

export function isAdmin() {
  return currentSession?.role === 'admin';
}

export function isCondomino() {
  return currentSession?.role === 'condomino';
}

export function isAuthenticated() {
  return !!currentSession;
}

// ─── listeners ────────────────────────────────────────────

export function onAuthChange(callback) {
  sessionListeners.add(callback);
  callback(currentSession);  // chama com estado atual
  return () => sessionListeners.delete(callback);
}

// ─── internos ─────────────────────────────────────────────

function setSession(session) {
  const antes = currentSession;
  currentSession = session;
  saveSession();
  // v2.23 · mudou quem está autenticado (login) → as subscrições Firestore criadas antes
  // (no ecrã de entrada, sem sessão) já não servem: reiniciar para o novo perfil.
  if (!antes || antes.role !== session?.role || antes.tenantId !== session?.tenantId) {
    try { store.reiniciar(); } catch (e) { console.warn('[auth] reiniciar store:', e); }
  }
  notifyListeners();
}

function saveSession() {
  if (currentSession) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(currentSession));
  } else {
    sessionStorage.removeItem(SESSION_KEY);
  }
}

function notifyListeners() {
  sessionListeners.forEach(cb => {
    try { cb(currentSession); } catch (e) { console.error('[auth] listener erro:', e); }
  });
}

// Debug helper
if (typeof window !== 'undefined') {
  window.__auth = { getSession, isAdmin, isCondomino, logout };
}
