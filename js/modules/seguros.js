/**
 * v2.28.36 · Seguros
 *
 * 1) Seguro de cada fração (preenchido pelo condómino no portal, ou pela administração):
 *    tenant.seguros = [{ id, seguradora, produto, apolice, objeto:'edificio'|'recheio'|'ambos',
 *                        incendio:true, capital_centimos, inicio, validade, notas, atualizadoEm, por }]
 *    Enquadramento: art. 1429.º do Código Civil — o seguro contra o risco de incêndio é obrigatório
 *    para as frações e para as partes comuns; cabe aos condóminos fazê-lo e, se não o fizerem no prazo
 *    e pelo valor fixados em assembleia, o administrador deve fazê-lo e reaver o prémio.
 *    O administrador verifica a existência do seguro (art. 1436.º, al. c)). Atualização anual
 *    obrigatória (DL 268/94, art. 5.º).
 *    Só se guardam os dados da apólice necessários para essa verificação (sem NIF, IBAN, data de
 *    nascimento ou credor hipotecário).
 *
 * 2) Seguro do condomínio (partes comuns), preenchido pela administração e público no portal:
 *    meta/config.seguroCondominio = { seguradora, produto, apolice, inicio, validade, premioAnual_centimos,
 *       capital_centimos, telefoneSinistros, mediador, coberturas:[{nome, capital_centimos, franquia}], notas }
 */

import * as store from '../store/local-store.js';

export const OBJETOS = { edificio: 'Edifício (a fração)', recheio: 'Recheio (conteúdo)', ambos: 'Edifício e recheio' };
export const DIAS_AVISO = 30;

const hojeISO = () => new Date().toISOString().slice(0, 10);
function diasAte(iso, hoje = hojeISO()) {
  if (!iso) return null;
  return Math.round((new Date(iso + 'T00:00:00') - new Date(hoje + 'T00:00:00')) / 86400000);
}

/** Estado de uma apólice: 'em_vigor' | 'a_expirar' | 'expirada' | 'sem_data' */
export function estadoApolice(s, hoje = hojeISO()) {
  const d = diasAte(s?.validade, hoje);
  if (d === null) return 'sem_data';
  if (d < 0) return 'expirada';
  if (d <= DIAS_AVISO) return 'a_expirar';
  return 'em_vigor';
}

/**
 * Situação da fração face ao seguro obrigatório (incêndio sobre o edifício/fração).
 * @returns {{ estado:'ok'|'a_expirar'|'expirado'|'sem_edificio'|'em_falta', texto, apolice }}
 */
export function situacaoFracao(tenant, hoje = hojeISO()) {
  const lista = (tenant?.seguros || []).filter(s => s && (s.objeto === 'edificio' || s.objeto === 'ambos') && s.incendio !== false);
  if (!(tenant?.seguros || []).length) return { estado: 'em_falta', texto: 'Sem seguro indicado' };
  if (!lista.length) return { estado: 'sem_edificio', texto: 'Só recheio · falta o seguro do edifício (incêndio)' };
  const ord = [...lista].sort((a, b) => String(b.validade || '').localeCompare(String(a.validade || '')));
  const melhor = ord.find(s => ['em_vigor', 'a_expirar', 'sem_data'].includes(estadoApolice(s, hoje))) || ord[0];
  const e = estadoApolice(melhor, hoje);
  if (e === 'expirada') return { estado: 'expirado', texto: `Apólice expirou a ${fmt(melhor.validade)}`, apolice: melhor };
  if (e === 'a_expirar') return { estado: 'a_expirar', texto: `Renova a ${fmt(melhor.validade)}`, apolice: melhor };
  return { estado: 'ok', texto: melhor.validade ? `Em vigor até ${fmt(melhor.validade)}` : 'Em vigor (sem data de renovação)', apolice: melhor };
}

function fmt(iso) { return iso ? iso.split('-').reverse().join('/') : ''; }

function limpar(s, por) {
  const txt = (v, n = 120) => String(v ?? '').trim().slice(0, n);
  const obj = OBJETOS[s.objeto] ? s.objeto : 'edificio';
  const data = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
  return {
    id: s.id || `seg_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    seguradora: txt(s.seguradora, 80), produto: txt(s.produto, 80), apolice: txt(s.apolice, 40),
    objeto: obj, incendio: s.incendio !== false,
    capital_centimos: Math.max(0, Math.round(Number(s.capital_centimos) || 0)),
    inicio: data(s.inicio), validade: data(s.validade), notas: txt(s.notas, 300),
    atualizadoEm: Date.now(), por: por || 'condomino',
  };
}

export function validar(s) {
  if (!String(s.seguradora || '').trim()) return 'Indique a seguradora.';
  if (!String(s.apolice || '').trim()) return 'Indique o número da apólice.';
  if (!s.validade) return 'Indique até quando a apólice está paga (data de renovação).';
  return null;
}

/** Grava (cria ou substitui) uma apólice da fração. `por`: 'condomino' | 'admin' */
export async function guardarApolice(tenantId, apolice, por) {
  const erro = validar(apolice);
  if (erro) throw new Error(erro);
  const t = await store.getDoc('tenants', tenantId);
  if (!t) throw new Error('Condómino não encontrado.');
  const nova = limpar(apolice, por);
  const lista = (t.seguros || []).filter(s => s.id !== nova.id);
  lista.push(nova);
  t.seguros = lista;
  t.segurosAtualizadoEm = Date.now();
  await store.setDoc('tenants', t);
  return nova;
}

export async function removerApolice(tenantId, id) {
  const t = await store.getDoc('tenants', tenantId);
  if (!t) return;
  t.seguros = (t.seguros || []).filter(s => s.id !== id);
  t.segurosAtualizadoEm = Date.now();
  await store.setDoc('tenants', t);
}

/** Lista para a administração: todas as frações com a situação do seguro. */
const ordemFr = (f) => String(f || '').replace(/^R\/?C/i, '0');
export async function resumoFracoes(hoje = hojeISO()) {
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm);
  return tenants.map(t => ({ tenantId: t.id, fraction: t.fraction, tenantName: t.name, seguros: t.seguros || [], ...situacaoFracao(t, hoje) }))
    .sort((a, b) => ordemFr(a.fraction).localeCompare(ordemFr(b.fraction), 'pt', { numeric: true }));
}

// ───────────── seguro do condomínio (partes comuns)
export async function lerCondominio() {
  const c = await store.getDoc('meta', 'config');
  return c?.seguroCondominio || null;
}

export async function guardarCondominio(s) {
  if (!String(s.seguradora || '').trim() || !String(s.apolice || '').trim()) throw new Error('Indique a seguradora e o número da apólice.');
  const txt = (v, n = 120) => String(v ?? '').trim().slice(0, n);
  const data = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : '');
  const doc = {
    seguradora: txt(s.seguradora, 80), produto: txt(s.produto, 80), apolice: txt(s.apolice, 40),
    inicio: data(s.inicio), validade: data(s.validade),
    premioAnual_centimos: Math.max(0, Math.round(Number(s.premioAnual_centimos) || 0)),
    capital_centimos: Math.max(0, Math.round(Number(s.capital_centimos) || 0)),
    telefoneSinistros: txt(s.telefoneSinistros, 30), mediador: txt(s.mediador, 120),
    coberturas: (s.coberturas || []).filter(c => String(c.nome || '').trim()).map(c => ({
      nome: txt(c.nome, 80), capital_centimos: Math.max(0, Math.round(Number(c.capital_centimos) || 0)), franquia: txt(c.franquia, 60),
    })),
    notas: txt(s.notas, 500), atualizadoEm: Date.now(),
  };
  await store.atualizarCampo('meta', 'config', ['seguroCondominio'], doc);
  return doc;
}

export { fmt as formatarData };
