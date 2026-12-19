/**
 * Store · facade que escolhe o backend em runtime.
 *
 * Backends:
 *   - 'local' (default) · localStorage via local-store-impl.js
 *   - 'firestore'       · Cloud Firestore via firestore-store.js
 *
 * Para alternar:
 *   localStorage.setItem('ar24_storage_backend', 'firestore'); location.reload();
 *
 * 60+ ficheiros importam de 'local-store.js' · este facade preserva a API
 * sem que mais nada precise mudar.
 */

import * as localImpl from './local-store-impl.js';
import { firebaseReady } from './firebase-config.js';

const BACKEND_KEY = 'ar24_storage_backend';

// Aguardar inicialização do Firebase (garante window.__firebase pronto)
await firebaseReady;

// Decidir backend:
//  1. Override explícito no localStorage (debug/fallback)
//  2. Senão, se Firebase configurado → Firestore (default em produção)
//  3. Senão → localStorage
const override = (typeof localStorage !== 'undefined' && localStorage.getItem(BACKEND_KEY)) || null;
const firebaseConfigurado = !!(typeof window !== 'undefined' && window.__firebase?.db);
const backend = override || (firebaseConfigurado ? 'firestore' : 'local');

let activeStore = localImpl;

if (backend === 'firestore') {
  try {
    const firestoreStore = await import('./firestore-store.js');
    await firestoreStore.bootstrap();
    activeStore = firestoreStore;
    console.log('[Store] Backend ativo: Firestore' + (override ? ' (override)' : ' (auto · Firebase configurado)'));
  } catch (e) {
    console.error('[Store] Firestore falhou · fallback para localStorage:', e);
  }
} else {
  console.log('[Store] Backend ativo: localStorage');
}

// ─── v2.28.38 · Privacidade (passo 2) ─────────────────────────────────────
// 1) Dados privados de meta/config (dívidas antigas por condómino, config push) vivem em
//    meta/privado, que só o admin lê. O admin continua a ver config "completo": getDoc junta
//    os dois e setDoc separa-os. Nenhum módulo precisa de saber disto.
// 2) O ledger de quotas (meta/quotas{ANO}) tem os pagamentos de TODOS. Cada gravação do admin
//    escreve também uma cópia por condómino (meta/quotas{ANO}_{tenantId}); o condómino lê só a
//    sua, e getDoc('meta','quotas{ANO}') devolve-lha no formato do ledger.
export const CHAVES_PRIVADAS = ['dividasAnoAnterior', 'push'];
const RE_LEDGER = /^quotas(\d{4})$/;
function sessaoAtual() {
  try { return JSON.parse(sessionStorage.getItem('ar24:session') || 'null'); } catch (e) { return null; }
}
const ehCondomino = () => { const s = sessaoAtual(); return s?.role === 'condomino' && !!s?.tenantId; };
export const idEspelhoQuotas = (ano, tenantId) => `quotas${ano}_${tenantId}`;

async function getDocPublico(col, id) {
  if (col !== 'meta') return activeStore.getDoc(col, id);
  if (id === 'config' && !ehCondomino()) {
    const c = await activeStore.getDoc('meta', 'config');
    const pv = await activeStore.getDoc('meta', 'privado');
    if (!c) return c;
    const out = { ...c };
    for (const k of CHAVES_PRIVADAS) if (pv && pv[k] !== undefined) out[k] = pv[k];
    return out;
  }
  const m = RE_LEDGER.exec(id || '');
  if (m && ehCondomino()) {
    const tid = sessaoAtual().tenantId;
    const e = await activeStore.getDoc('meta', idEspelhoQuotas(m[1], tid));
    if (!e) return null;
    return { id, ano: m[1], pagamentos: { [tid]: e.pagamentos || {} }, quotaMensal: e.quotaMensal != null ? { [tid]: e.quotaMensal } : {} };
  }
  return activeStore.getDoc(col, id);
}

async function setDocPublico(col, data) {
  if (col === 'meta' && data?.id === 'config') {
    const pub = { ...data };
    const priv = { id: 'privado' };
    let temPriv = false;
    for (const k of CHAVES_PRIVADAS) { if (pub[k] !== undefined) { priv[k] = pub[k]; temPriv = true; } delete pub[k]; }
    // Só grava privado quando a escrita traz chaves privadas (nunca apaga o que lá está por omissão).
    if (temPriv) {
      const pvAtual = (await activeStore.getDoc('meta', 'privado')) || {};
      await activeStore.setDoc('meta', { ...pvAtual, ...priv, atualizadoEm: Date.now() });
    }
    return activeStore.setDoc('meta', pub);
  }
  const r = await activeStore.setDoc(col, data);
  if (col === 'meta' && RE_LEDGER.test(data?.id || '')) await escreverEspelhosQuotas(data);
  return r;
}

/** Escreve (só o que mudou) as cópias por condómino de um ledger de quotas. */
export async function escreverEspelhosQuotas(ledger) {
  const ano = RE_LEDGER.exec(ledger?.id || '')?.[1];
  if (!ano) return 0;
  const ids = new Set([...Object.keys(ledger.pagamentos || {}), ...Object.keys(ledger.quotaMensal || {})]);
  let n = 0;
  for (const tid of ids) {
    const doc = { id: idEspelhoQuotas(ano, tid), tipoDoc: 'espelhoQuotas', ano, tenantId: tid,
      pagamentos: ledger.pagamentos?.[tid] || {}, quotaMensal: ledger.quotaMensal?.[tid] ?? null };
    const atual = await activeStore.getDoc('meta', doc.id);
    if (atual && JSON.stringify(atual.pagamentos || {}) === JSON.stringify(doc.pagamentos) && (atual.quotaMensal ?? null) === doc.quotaMensal) continue;
    await activeStore.setDoc('meta', { ...doc, atualizadoEm: Date.now() });
    n++;
  }
  return n;
}

/**
 * Admin · põe os dados existentes no formato novo (idempotente, barato):
 * move chaves privadas de config para privado e cria as cópias dos ledgers.
 */
export async function sincronizarPrivacidade() {
  if (ehCondomino()) return { movidas: 0, espelhos: 0 };
  let movidas = 0, espelhos = 0;
  const raw = await activeStore.getDoc('meta', 'config');
  if (raw && CHAVES_PRIVADAS.some(k => raw[k] !== undefined)) {
    const pv = (await activeStore.getDoc('meta', 'privado')) || { id: 'privado' };
    const novo = { ...pv };
    for (const k of CHAVES_PRIVADAS) if (raw[k] !== undefined) { novo[k] = raw[k]; movidas++; }
    await activeStore.setDoc('meta', { ...novo, atualizadoEm: Date.now() });
    const pub = { ...raw }; for (const k of CHAVES_PRIVADAS) delete pub[k];
    await activeStore.setDoc('meta', pub);
  }
  for (const d of await activeStore.listDocs('meta')) {
    if (RE_LEDGER.test(d.id)) espelhos += await escreverEspelhosQuotas(d);
  }
  return { movidas, espelhos };
}

// Re-export · API idêntica para os 60+ ficheiros
export const listDocs = (...a) => activeStore.listDocs(...a);
export const getDoc = (...a) => getDocPublico(...a);
export const setDoc = (...a) => setDocPublico(...a);
export const deleteDoc = (...a) => activeStore.deleteDoc(...a);
export const queryDocs = (...a) => activeStore.queryDocs(...a);
export const onSnapshot = (...a) => activeStore.onSnapshot(...a);
export const exportAll = (...a) => activeStore.exportAll(...a);
export const importAll = (...a) => activeStore.importAll(...a);
export const importarSnapshot = (...a) =>
  activeStore.importarSnapshot ? activeStore.importarSnapshot(...a) : activeStore.importAll(...a);
export const clearAll = (...a) => activeStore.clearAll(...a);

/** v2.27 · atualiza só um campo de um documento (Firestore: updateDoc). */
export async function atualizarCampo(col, id, caminho, valor) {
  if (col === 'meta' && id === 'config' && CHAVES_PRIVADAS.includes(caminho[0])) {   // v2.28.38
    const pv = (await activeStore.getDoc('meta', 'privado')) || { id: 'privado' };
    let o = pv;
    for (const k of caminho.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
    o[caminho[caminho.length - 1]] = valor;
    return activeStore.setDoc('meta', pv);
  }
  if (typeof activeStore.atualizarCampo === 'function') return activeStore.atualizarCampo(col, id, caminho, valor);
  const d = await activeStore.getDoc(col, id);
  if (!d) throw new Error(`Documento ${col}/${id} não existe.`);
  let o = d;
  for (const k of caminho.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  o[caminho[caminho.length - 1]] = valor;
  return activeStore.setDoc(col, d);
}

/** v2.23 · leitura direta do servidor (Firestore) · em localStorage = getDoc normal. */
export async function lerDocDireto(col, id) {
  if (typeof activeStore.lerDocDireto === 'function') return activeStore.lerDocDireto(col, id);
  return activeStore.getDoc(col, id);
}
/** v2.23 · reinicia subscrições/cache para a sessão atual (Firestore) · noop em localStorage. */
export function reiniciar() {
  if (typeof activeStore.reiniciar === 'function') activeStore.reiniciar();
}

/**
 * v2.15 · contador atómico (Firestore: transação). Em localStorage não há
 * concorrência, por isso basta ler-somar-gravar.
 * @returns valor antes do incremento
 */
export async function incrementarContador(col, id, caminho, inicial = 1) {
  if (typeof activeStore.incrementarContador === 'function') {
    return activeStore.incrementarContador(col, id, caminho, inicial);
  }
  const d = await activeStore.getDoc(col, id);
  if (!d) throw new Error(`Documento ${col}/${id} não existe.`);
  let o = d;
  for (const k of caminho.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  const ult = caminho[caminho.length - 1];
  const cur = (typeof o[ult] === 'number' && o[ult] > 0) ? o[ult] : inicial;
  o[ult] = cur + 1;
  await activeStore.setDoc(col, d);
  return cur;
}

// verifyDocOnServer · só existe em Firestore (no localStorage retorna true sempre,
// porque a "verificação no servidor" não se aplica)
export const verifyDocOnServer = async (col, id) => {
  if (typeof activeStore.verifyDocOnServer === 'function') {
    return activeStore.verifyDocOnServer(col, id);
  }
  return true; // localStorage · operação sempre confirmada localmente
};

// Utilitários do selector
export function getBackend() { return backend; }
export function setBackend(name) {
  if (!['local', 'firestore'].includes(name)) throw new Error("Backend inválido (use 'local' ou 'firestore')");
  localStorage.setItem(BACKEND_KEY, name);
  return name;
}

if (typeof window !== 'undefined') {
  window.__store = {
    listDocs, getDoc, setDoc, deleteDoc, queryDocs, exportAll, importAll, importarSnapshot, clearAll,
    getBackend, setBackend
  };
}
