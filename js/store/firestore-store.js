import * as dialogo from '../ui/dialogo.js';
/**
 * Firestore Store · adapter compatível com local-store.js
 *
 * API igual ao local-store · todas as funções são async.
 * Mantém um cache em memória (sincronizado via onSnapshot) para que
 * as chamadas síncronas que ainda existem no código funcionem.
 *
 * Configuração:
 *   - Importar Firebase SDK no index.html (CDN modular v10+)
 *   - window.__firebase = { app, db } definidos em firebase-config.js
 *   - Esta camada usa firebase/firestore via window.__firebase
 */

const FIRESTORE_COLLECTIONS = [
  'meta',
  'tenants',
  'users',
  'receipts',
  'pagamentosDespesa',
  'rubricas',
  'planos',
  'prestacoes',
  'outrosRecebimentos',
  'movimentosBPI',
  'comunicacoes',
  'orcamentos',
  'manutencoes',
  // v2.15 · faltavam: sem subscrição, o histórico de avisos/declarações ficava
  // vazio após recarregar e o backup (exportAll) não as incluía.
  // Só o ADMIN subscreve (o condómino não lê estas coleções).
  'avisosAtraso',
  'declaracoes'
];

// ─── Bloco 3 · classificação das coleções para o CONDÓMINO ───────────────
// "próprias"  · contêm um campo tenantId · o condómino só pode ler as suas
// "coletivas" · dados do condomínio · qualquer autenticado pode ler inteiras
// "comunicacoes" · caso especial (3 subscrições · Opção B) tratado à parte
// "ocultas"   · o condómino NÃO subscreve de todo (admin-only)
const COND_OWN_COLLECTIONS = ['receipts'];   // prestacoes: subscrita à parte (v2.28.38)
// v2.28.38 · passo 2 de privacidade: o condómino já não subscreve coleções inteiras.
//  - meta: só config, condominio, resumos publicados e a SUA cópia do ledger de quotas;
//  - planos: os seus acordos (tenantId) e os planos das suas prestações;
//  - movimentos, despesas, orçamentos, rúbricas, etc.: o portal usa o resumo publicado.
const COND_COLLECTIVE_COLLECTIONS = [];
const COND_HIDDEN_COLLECTIONS = ['users', 'rubricas', 'pagamentosDespesa', 'outrosRecebimentos',
  'movimentosBPI', 'orcamentos', 'manutencoes', 'avisosAtraso', 'declaracoes'];
// 'tenants' é tratado à parte para o condómino: subscreve SÓ o seu documento
// (as regras só permitem ler o próprio tenant, não a coleção inteira).

// Cache em memória · espelha Firestore em tempo real via onSnapshot
const cache = new Map();
const listeners = new Map();
const unsubs = new Map();
let bootstrapPromise = null;

/**
 * Lê a sessão guardada (sessionStorage) para saber quem está autenticado.
 * Com a Abordagem 2 (reload após login), no arranque a sessão já existe.
 * Devolve o objeto de sessão ou null.
 */
function readSession() {
  try {
    const raw = sessionStorage.getItem('ar24:session');
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/**
 * Cria uma subscrição onSnapshot a uma referência (coleção ou query) e
 * popula o cache da coleção `col`. Resolve a promise no primeiro snapshot.
 * Com merge=true, vários onSnapshot escrevem na mesma coleção combinando por id
 * (necessário para as comunicações, que têm 3 subscrições).
 */
/** v2.28.38 · subscreve UM documento (get) e junta-o ao cache da coleção. */
function subscribeDoc(col, ref, onSnapshotFn, resolve) {
  let primeiro = true;
  const unsub = onSnapshotFn(ref,
    (snap) => {
      const items = (cache.get(col) || []).filter(d => d.id !== snap.id);
      if (snap.exists()) items.push({ id: snap.id, ...snap.data() });
      cache.set(col, items);
      const lst = listeners.get(col);
      if (lst) lst.forEach(cb => cb([...items]));
      if (primeiro) { primeiro = false; resolve(); }
    },
    (err) => {
      console.warn(`Firestore ${col}/${snap_id(ref)} sem acesso:`, err?.code || err);
      if (!cache.has(col)) cache.set(col, []);
      if (primeiro) { primeiro = false; resolve(); }
    }
  );
  unsubs.set(`${col}/${snap_id(ref)}#${unsubs.size}`, unsub);
}
const snap_id = (ref) => ref?.id || '?';

function subscribe(col, ref, onSnapshotFn, resolve, { merge = false } = {}) {
  const unsub = onSnapshotFn(ref,
    (snap) => {
      if (merge) {
        const current = cache.get(col) || [];
        const byId = new Map(current.map(d => [d.id, d]));
        snap.forEach(d => byId.set(d.id, { id: d.id, ...d.data() }));
        cache.set(col, [...byId.values()]);
      } else {
        const items = [];
        snap.forEach(d => items.push({ id: d.id, ...d.data() }));
        cache.set(col, items);
      }
      const lst = listeners.get(col);
      if (lst) lst.forEach(cb => cb([...cache.get(col)]));
      resolve();
    },
    (err) => {
      console.error(`Firestore subscribe ${col} falhou:`, err);
      if (!cache.has(col)) cache.set(col, []);
      resolve();
    }
  );
  const key = unsubs.has(col) ? `${col}#${unsubs.size}` : col;
  unsubs.set(key, unsub);
}

/**
 * Inicializa as subscrições Firestore consoante o utilizador autenticado.
 *  - ADMIN (ou sem sessão · ex.: ecrã de login) → subscreve TUDO, como sempre.
 *  - CONDÓMINO → coletivas inteiras + próprias filtradas por tenantId
 *    + comunicações (3 subscrições · Opção B). Coleções admin-only não são subscritas.
 */
export async function bootstrap() {
  if (bootstrapPromise) return bootstrapPromise;
  bootstrapPromise = (async () => {
    if (!window.__firebase?.db) {
      throw new Error('Firebase não inicializado · adiciona firebase-config.js ao index.html');
    }
    const { collection, onSnapshot, query, where } = window.__firebase.firestoreFns;
    const db = window.__firebase.db;

    const session = readSession();
    const isCondomino = session?.role === 'condomino' && !!session?.tenantId;

    const promises = [];

    if (!isCondomino) {
      // ── ADMIN ou sem sessão · comportamento original (subscreve tudo) ──
      for (const col of FIRESTORE_COLLECTIONS) {
        promises.push(new Promise((resolve) => {
          subscribe(col, collection(db, col), onSnapshot, resolve);
        }));
      }
      console.log('[Firestore] Bootstrap · modo ADMIN/total');
    } else {
      // ── CONDÓMINO · subscrição filtrada ──
      const tid = session.tenantId;

      for (const col of COND_COLLECTIVE_COLLECTIONS) {
        promises.push(new Promise((resolve) => {
          subscribe(col, collection(db, col), onSnapshot, resolve);
        }));
      }

      for (const col of COND_OWN_COLLECTIONS) {
        promises.push(new Promise((resolve) => {
          const q = query(collection(db, col), where('tenantId', '==', tid));
          subscribe(col, q, onSnapshot, resolve);
        }));
      }

      // v2.28.38 · meta documento a documento
      const { doc } = window.__firebase.firestoreFns;
      cache.set('meta', []);
      const anoAtual = new Date().getFullYear();
      const idsMeta = ['config', 'condominio'];
      for (let a = 2026; a <= anoAtual + 1; a++) idsMeta.push(`resumoPublico${a}`, `quotas${a}_${tid}`);
      for (const id of idsMeta) {
        promises.push(new Promise((resolve) => subscribeDoc('meta', doc(db, 'meta', id), onSnapshot, resolve)));
      }

      // v2.28.38 · planos: os seus acordos + os planos das suas prestações (depois de as ler)
      cache.set('planos', []);
      promises.push(new Promise((resolve) => {
        subscribe('planos', query(collection(db, 'planos'), where('tenantId', '==', tid)), onSnapshot, resolve, { merge: true });
      }));
      const prestacoesProntas = new Promise((resolve) => {
        subscribe('prestacoes', query(collection(db, 'prestacoes'), where('tenantId', '==', tid)), onSnapshot, resolve);
      });
      promises.push(prestacoesProntas.then(() => {
        const ids = [...new Set((cache.get('prestacoes') || []).map(p => p.planoId).filter(Boolean))];
        return Promise.all(ids.map(id => new Promise((resolve) => subscribeDoc('planos', doc(db, 'planos', id), onSnapshot, resolve))));
      }));

      // tenants · o condómino só pode ler o SEU documento (não a coleção toda).
      // Subscrição filtrada pelo ID do documento (== tenantId do claim).
      promises.push(new Promise((resolve) => {
        const { documentId } = window.__firebase.firestoreFns;
        const q = query(collection(db, 'tenants'), where(documentId(), '==', tid));
        subscribe('tenants', q, onSnapshot, resolve);
      }));

      for (const col of COND_HIDDEN_COLLECTIONS) {
        cache.set(col, []);
      }

      // Comunicações · Opção B · 3 subscrições combinadas (merge por id)
      cache.set('comunicacoes', []);
      const comCol = collection(db, 'comunicacoes');
      const comQueries = [
        query(comCol, where('destinatarios', 'array-contains', 'todos')),
        query(comCol, where('destinatarios', 'array-contains', tid)),
        query(comCol, where('remetenteId', '==', tid))
      ];
      for (const q of comQueries) {
        promises.push(new Promise((resolve) => {
          subscribe('comunicacoes', q, onSnapshot, resolve, { merge: true });
        }));
      }

      console.log(`[Firestore] Bootstrap · modo CONDÓMINO (${tid}) · leitura filtrada`);
    }

    await Promise.all(promises);
    console.log('[Firestore] Bootstrap completo · cache populado');
  })();
  return bootstrapPromise;
}

/**
 * v2.23 · Lê UM documento diretamente do servidor (sem passar pelo cache das subscrições).
 * Usado no login do condómino: nesse momento as subscrições foram criadas ANTES do login
 * (ecrã de entrada, sem sessão) e o cache de 'tenants' está vazio → "Fração não encontrada".
 */
export async function lerDocDireto(col, id) {
  if (!window.__firebase?.db) throw new Error('Firebase não inicializado.');
  const fs = await import('https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js');
  const snap = await fs.getDoc(fs.doc(window.__firebase.db, col, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * v2.23 · Desfaz as subscrições e o cache para que a próxima leitura volte a subscrever
 * conforme a sessão ATUAL (admin = tudo; condómino = só o seu). Chamado logo após o login.
 */
export function reiniciar() {
  for (const u of unsubs.values()) { try { u(); } catch (e) { /* ignora */ } }
  unsubs.clear();
  cache.clear();
  bootstrapPromise = null;
  console.log('[Firestore] subscrições reiniciadas para a nova sessão');
}

/**
 * v2.27 · Atualiza UM campo (caminho) de um documento sem reescrever o resto (updateDoc).
 */
export async function atualizarCampo(col, id, caminho, valor) {
  await bootstrap();
  const fs = await import('https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js');
  await fs.updateDoc(fs.doc(window.__firebase.db, col, id), new fs.FieldPath(...caminho), valor);
  const item = ensureCache(col).find(d => d.id === id);
  if (item) {
    let o = item;
    for (const k of caminho.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
    o[caminho[caminho.length - 1]] = valor;
  }
}

function ensureCache(col) {
  if (!cache.has(col)) cache.set(col, []);
  return cache.get(col);
}

export async function listDocs(col) {
  await bootstrap();
  return [...ensureCache(col)];
}

export async function getDoc(col, id) {
  await bootstrap();
  return ensureCache(col).find(d => d.id === id) || null;
}

export async function setDoc(col, data) {
  await bootstrap();
  const { doc, setDoc: fsSetDoc } = window.__firebase.firestoreFns;
  const db = window.__firebase.db;
  const docData = { ...data };
  if (!docData.id) docData.id = generateId();
  const id = docData.id;
  const { id: _omit, ...payload } = docData;  // id vai como path, não como campo
  await fsSetDoc(doc(db, col, id), payload, { merge: false });
  // Atualizar cache local imediatamente (onSnapshot vai confirmar)
  const items = ensureCache(col);
  const idx = items.findIndex(d => d.id === id);
  if (idx >= 0) items[idx] = { ...docData };
  else items.push({ ...docData });
  return { ...docData };
}

/**
 * v2.15 · Incrementa ATOMICAMENTE um contador numérico dentro de um documento
 * (transação Firestore) e devolve o valor ANTES do incremento.
 * Ex.: incrementarContador('meta', 'config', ['nextNumberByYear', '2027'])
 *  → 1 (e o campo passa a 2). Só toca nesse campo (não reescreve o doc inteiro),
 *  por isso dois operadores a emitir ao mesmo tempo nunca recebem o mesmo número.
 * O SDK é importado do mesmo URL do firebase-config.js (mesma instância).
 */
export async function incrementarContador(col, id, caminho, inicial = 1) {
  await bootstrap();
  const fs = await import('https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js');
  const db = window.__firebase.db;
  const ref = fs.doc(db, col, id);
  const fieldPath = new fs.FieldPath(...caminho);
  const atual = await fs.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error(`Documento ${col}/${id} não existe.`);
    let v = snap.data();
    for (const k of caminho) v = (v && typeof v === 'object') ? v[k] : undefined;
    const cur = (typeof v === 'number' && v > 0) ? v : inicial;
    tx.update(ref, fieldPath, cur + 1);
    return cur;
  });
  // Refletir já no cache local (o onSnapshot confirma a seguir)
  const item = ensureCache(col).find(d => d.id === id);
  if (item) {
    let o = item;
    for (const k of caminho.slice(0, -1)) { if (!o[k] || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
    o[caminho[caminho.length - 1]] = atual + 1;
  }
  return atual;
}

export async function deleteDoc(col, id) {
  await bootstrap();
  const { doc, deleteDoc: fsDelDoc } = window.__firebase.firestoreFns;
  const db = window.__firebase.db;
  try {
    await fsDelDoc(doc(db, col, id));
    const items = ensureCache(col);
    const idx = items.findIndex(d => d.id === id);
    if (idx >= 0) items.splice(idx, 1);
    return true;
  } catch (e) {
    console.error('deleteDoc:', e);
    return false;
  }
}

export async function queryDocs(col, filters = {}) {
  await bootstrap();
  const items = ensureCache(col);
  return items.filter(d =>
    Object.entries(filters).every(([k, v]) => d[k] === v)
  );
}

export function onSnapshot(col, callback) {
  if (!listeners.has(col)) listeners.set(col, new Set());
  listeners.get(col).add(callback);
  // Chamada imediata com estado actual
  callback([...ensureCache(col)]);
  return () => listeners.get(col)?.delete(callback);
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/**
 * Exporta tudo (compatibilidade · usado em backup).
 */
export async function exportAll() {
  await bootstrap();
  // v1.0.39 · ler do SERVIDOR (não da cache local) para garantir backup COMPLETO.
  // A leitura por cache podia devolver coleções parciais (ex.: 113 de 427 recibos)
  // se a sincronização ainda não tivesse terminado.
  const f = window.__firebase?.firestoreFns;
  const db = window.__firebase?.db;
  const out = {};
  for (const col of FIRESTORE_COLLECTIONS) {
    try {
      const snap = await f.getDocsFromServer(f.collection(db, col));
      out[col] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    } catch (e) {
      console.warn(`[backup] ${col}: falha a ler do servidor, uso cache. ${e.message}`);
      out[col] = ensureCache(col);
    }
  }
  return out;
}

/**
 * Importa um snapshot completo · usa batch writes.
 * ATENÇÃO · sobrescreve dados existentes.
 */
export async function importAll(data) {
  await bootstrap();
  const { doc, writeBatch } = window.__firebase.firestoreFns;
  const db = window.__firebase.db;
  let totalDocs = 0;

  for (const col of FIRESTORE_COLLECTIONS) {
    const items = data[col];
    if (!Array.isArray(items)) continue;

    // Firestore batch limite: 500 ops · partir em chunks
    for (let i = 0; i < items.length; i += 400) {
      const chunk = items.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const id = item.id || generateId();
        const { id: _omit, ...payload } = item;
        batch.set(doc(db, col, id), payload, { merge: false });
      }
      await batch.commit();
      totalDocs += chunk.length;
    }
  }
  console.log(`[Firestore] Imported ${totalDocs} docs`);
  return totalDocs;
}

export async function importarSnapshot(snapshot) {
  return importAll(snapshot);
}

/**
 * Limpa todas as coleções (perigoso).
 */
export async function clearAll() {
  if (!await dialogo.confirmar('Vais apagar TODOS os dados no Firestore. Continuar?')) return;
  await bootstrap();
  const { doc, writeBatch } = window.__firebase.firestoreFns;
  const db = window.__firebase.db;

  for (const col of FIRESTORE_COLLECTIONS) {
    const items = ensureCache(col);
    for (let i = 0; i < items.length; i += 400) {
      const chunk = items.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const it of chunk) batch.delete(doc(db, col, it.id));
      await batch.commit();
    }
  }
  console.log('[Firestore] All cleared');
}

if (typeof window !== 'undefined') {
  window.__firestoreStore = { listDocs, getDoc, setDoc, deleteDoc, queryDocs, exportAll, importAll, clearAll, bootstrap };
}

/**
 * Verifica DIRECTAMENTE no servidor Firestore (bypass cache local) se um doc existe.
 * Útil após writes críticos para confirmar persistência (regras podem rejeitar e o
 * cache local mostra "ok" temporariamente).
 *
 * @param {string} col - nome da coleção
 * @param {string} id - id do doc
 * @returns {Promise<boolean>} true se existe no servidor
 */
export async function verifyDocOnServer(col, id) {
  try {
    const { doc, getDocFromServer } = window.__firebase.firestoreFns;
    const db = window.__firebase.db;
    const snap = await getDocFromServer(doc(db, col, id));
    return snap.exists();
  } catch (e) {
    console.warn('[verifyDocOnServer] erro:', e.message);
    // Se falhar a verificação (rede, etc.) não bloqueia · retorna true (best-effort)
    return true;
  }
}
