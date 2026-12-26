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
export const CHAVES_PRIVADAS = ['dividasAnoAnterior', 'push.adminApiKey'];   // caminhos (a.b = campo b dentro de a) · push removido na v02.32; a chave fica privada caso exista um resto antigo
const RE_LEDGER = /^quotas(\d{4})$/;
function sessaoAtual() {
  try { return JSON.parse(sessionStorage.getItem('ar24:session') || 'null'); } catch (e) { return null; }
}
const ehCondomino = () => { const s = sessaoAtual(); return s?.role === 'condomino' && !!s?.tenantId; };
export const idEspelhoQuotas = (ano, tenantId) => `quotas${ano}_${tenantId}`;
const copia = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
function lerCaminho(o, cam) { let x = o; for (const k of cam.split('.')) { if (x == null || typeof x !== 'object') return undefined; x = x[k]; } return x; }
function porCaminho(o, cam, v) { const ks = cam.split('.'); let x = o; for (const k of ks.slice(0, -1)) { if (!x[k] || typeof x[k] !== 'object') x[k] = {}; x = x[k]; } x[ks[ks.length - 1]] = v; }
function tirarCaminho(o, cam) {
  const ks = cam.split('.'); let x = o;
  for (const k of ks.slice(0, -1)) { if (!x || typeof x !== 'object') return; x = x[k]; }
  if (x && typeof x === 'object') delete x[ks[ks.length - 1]];
}

async function getDocPublico(col, id) {
  if (col !== 'meta') return activeStore.getDoc(col, id);
  if (id === 'config' && !ehCondomino()) {
    const c = await activeStore.getDoc('meta', 'config');
    if (!c) return c;
    const pv = await activeStore.getDoc('meta', 'privado');
    const out = copia(c);
    for (const cam of CHAVES_PRIVADAS) { const v = lerCaminho(pv, cam); if (v !== undefined) porCaminho(out, cam, copia(v)); }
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

/** Separa as partes privadas de um config "completo": devolve { pub, priv, temPriv }. */
function separarConfig(data) {
  const pub = copia(data); const priv = {}; let temPriv = false;
  for (const cam of CHAVES_PRIVADAS) {
    const v = lerCaminho(pub, cam);
    if (v !== undefined) { porCaminho(priv, cam, v); temPriv = true; }
    tirarCaminho(pub, cam);
  }
  return { pub, priv, temPriv };
}
async function gravarPrivado(priv) {
  // Só grava o que veio; nunca apaga por omissão o que lá está.
  const novo = copia((await activeStore.getDoc('meta', 'privado')) || { id: 'privado' });
  for (const cam of CHAVES_PRIVADAS) { const v = lerCaminho(priv, cam); if (v !== undefined) porCaminho(novo, cam, v); }
  novo.id = 'privado'; novo.atualizadoEm = Date.now();
  return activeStore.setDoc('meta', novo);
}

async function setDocPublico(col, data) {
  if (col === 'meta' && data?.id === 'config') {
    const { pub, priv, temPriv } = separarConfig(data);
    if (temPriv) await gravarPrivado(priv);
    return activeStore.setDoc('meta', pub);
  }
  const r = await activeStore.setDoc(col, data);
  if (col === 'meta' && RE_LEDGER.test(data?.id || '')) await escreverEspelhosQuotas(data);
  return r;
}

/**
 * v03.01 · Admin: grava na cópia do condómino (meta/quotasAAAA_{tenantId}, que só ele e o admin leem)
 * o resumo dos seus valores em aberto (quotas, dívidas antigas, planos, acordo), para o portal mostrar
 * exatamente o mesmo que a administração vê. Só escreve se mudou.
 */
export async function gravarEmAbertoCondomino(ano, tenantId, emAberto) {
  const id = idEspelhoQuotas(ano, tenantId);
  const atual = (await activeStore.getDoc('meta', id)) || { id, tipoDoc: 'espelhoQuotas', ano: String(ano), tenantId, pagamentos: {}, quotaMensal: null };
  if (JSON.stringify(atual.emAberto?.itens || null) === JSON.stringify(emAberto.itens) && atual.emAberto?.total_centimos === emAberto.total_centimos) return false;
  await activeStore.setDoc('meta', { ...atual, emAberto: { ...emAberto, atualizadoEm: Date.now() } });
  return true;
}

/** v03.01 · Condómino: o seu resumo de valores em aberto publicado pela administração (ou null). */
export async function lerMeuEmAberto(ano) {
  const tid = sessaoAtual()?.tenantId;
  if (!tid) return null;
  return (await activeStore.getDoc('meta', idEspelhoQuotas(ano, tid)))?.emAberto || null;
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
    if (atual?.emAberto) doc.emAberto = atual.emAberto;   // v03.01 · não perder o resumo de valores em aberto
    await activeStore.setDoc('meta', { ...doc, atualizadoEm: Date.now() });
    n++;
  }
  return n;
}

/**
 * Admin · põe os dados existentes no formato novo (idempotente, barato):
 * move as partes privadas de config para meta/privado e cria as cópias dos ledgers.
 */
export async function sincronizarPrivacidade() {
  if (ehCondomino()) return { movidas: 0, espelhos: 0 };
  let movidas = 0, espelhos = 0;
  const raw = await activeStore.getDoc('meta', 'config');
  if (raw) {
    const { pub, priv, temPriv } = separarConfig(raw);
    if (temPriv) {
      movidas = CHAVES_PRIVADAS.filter(c => lerCaminho(priv, c) !== undefined).length;
      await gravarPrivado(priv);
      await activeStore.setDoc('meta', pub);
    }
  }
  for (const d of await activeStore.listDocs('meta')) {
    if (RE_LEDGER.test(d.id)) espelhos += await escreverEspelhosQuotas(d);
  }
  // v03.01 · RGPD: apagar a coleção 'users' do login antigo (hashes de passwords baseadas no NIF).
  // O acesso ao portal vive só no Firebase Auth desde a v02.30. Idempotente.
  let antigos = 0;
  try {
    for (const u of await activeStore.listDocs('users')) { await activeStore.deleteDoc('users', u.id); antigos++; }
    if (antigos) console.log(`[privacidade] ${antigos} registo(s) da coleção 'users' antiga apagado(s).`);
  } catch (e) { console.warn('[privacidade] users antigos:', e?.message || e); }
  return { movidas, espelhos, antigos };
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
  if (col === 'meta' && id === 'config') {   // v2.28.39 · partes privadas vão para meta/privado
    const cam = caminho.join('.');
    if (CHAVES_PRIVADAS.some(p => p === cam || p.startsWith(cam + '.') || cam.startsWith(p + '.'))) {
      const c = (await getDocPublico('meta', 'config')) || { id: 'config' };
      porCaminho(c, cam, valor);
      return setDocPublico('meta', c);
    }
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
