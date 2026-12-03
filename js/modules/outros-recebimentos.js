/**
 * Outros Recebimentos · receitas que não são quotas nem prestações.
 *
 * Exemplos: devoluções de fornecedores, reembolsos de seguros,
 * juros bancários, donativos, vendas pontuais.
 *
 * Aplica lógica de estorno (igual a despesas e recibos).
 */

import * as store from '../store/local-store.js';
import * as exercicio from './exercicio.js';
import { todayISO } from '../utils/format.js';

/**
 * Regista um novo recebimento.
 * @param {Object} data
 * @param {number} data.valor_centimos - > 0
 * @param {string} [data.data] - data ISO
 * @param {string} data.descricao
 * @param {string} [data.tenantId] - se associado a um condómino
 * @param {string} [data.origem] - quem pagou
 */
export async function registar(data, operatorName) {
  if (!data.valor_centimos || data.valor_centimos <= 0) throw new Error('Valor inválido.');
  if (!data.descricao || !data.descricao.trim()) throw new Error('Indica uma descrição.');

  const dataRec = data.data || todayISO();
  const ano = dataRec.split('-')[0];
  await exercicio.assertAberto(dataRec, 'registar recebimentos');  // v2.15

  let tenantName = null;
  if (data.tenantId) {
    const t = await store.getDoc('tenants', data.tenantId);
    if (t) tenantName = t.name;
  }

  const doc = {
    ano,
    data: dataRec,
    valor_centimos: data.valor_centimos,
    descricao: data.descricao.trim(),
    origem: data.origem || tenantName || '—',
    tenantId: data.tenantId || null,
    tenantName,
    cancelado: false,
    estornoDe: null,
    registadoPor: operatorName || null,
    createdAt: Date.now()
  };
  return await store.setDoc('outrosRecebimentos', doc);
}

/**
 * Cancela um recebimento (cria estorno · NÃO apaga).
 */
export async function cancelar(id, motivo, operatorName) {
  const original = await store.getDoc('outrosRecebimentos', id);
  if (!original) throw new Error('Recebimento não encontrado.');
  if (original.cancelado) throw new Error('Recebimento já cancelado.');
  await exercicio.assertAberto(original.data || original.ano, 'cancelar recebimentos');  // v2.15

  original.cancelado = true;
  original.canceladoEm = Date.now();
  original.canceladoPor = operatorName || null;
  original.motivoCancelamento = motivo || 'Cancelado pelo administrador';
  await store.setDoc('outrosRecebimentos', original);

  const estorno = {
    ano: original.ano,
    data: todayISO(),
    valor_centimos: -original.valor_centimos,
    descricao: `Estorno: ${original.descricao}. ${motivo || ''}`.trim(),
    origem: original.origem,
    tenantId: original.tenantId,
    tenantName: original.tenantName,
    cancelado: false,
    estornoDe: id,
    registadoPor: operatorName || null,
    createdAt: Date.now()
  };
  return await store.setDoc('outrosRecebimentos', estorno);
}

export async function listar(filters = {}) {
  let all = await store.listDocs('outrosRecebimentos');
  if (filters.ano) all = all.filter(d => d.ano === filters.ano);
  if (filters.tenantId) all = all.filter(d => d.tenantId === filters.tenantId);
  all.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  return all;
}

/**
 * v2.15 · Conta como receita um recibo "Outro recebimento" que não foi registado
 * em Outros Recebimentos (ex.: transferência da CMA de 3/3/2026, recibo 027/ADM2026).
 *
 * Cria uma entrada ESPELHO em outrosRecebimentos:
 *   - conta nas receitas do exercício (Preparação da Reunião, Análise);
 *   - NUNCA conta no saldo bancário (espelhoDeRecibo=true) · o dinheiro já está no
 *     saldo através do recibo (ou do saldo inicial, se for anterior ao início de gestão).
 * O recibo passa a excluirDeContagem=true para não aparecer duas vezes na Análise mensal.
 * Idempotente: se o recibo já estiver ligado, não faz nada.
 */
export async function contabilizarRecibo(reciboId, operatorName) {
  const r = await store.getDoc('receipts', reciboId);
  if (!r) throw new Error('Recibo não encontrado.');
  if (r.cancelado || r.estornoDe || r.tipo === 'estorno') throw new Error('Recibo cancelado ou estorno · não pode ser contabilizado.');
  if (!['outro', 'recebimento'].includes(r.tipo)) throw new Error('Só recibos de "Outro recebimento" podem ser contabilizados por aqui.');
  if (r.outroRecebimentoId) {
    const ja = await store.getDoc('outrosRecebimentos', r.outroRecebimentoId);
    if (ja && !ja.cancelado) return ja;   // já está contabilizado
  }
  await exercicio.assertAberto(r.data || r.ano, 'alterar receitas');

  const ano = r.ano || (r.data || '').slice(0, 4);
  const doc = await store.setDoc('outrosRecebimentos', {
    ano,
    data: r.data,
    valor_centimos: r.valor_centimos,
    descricao: r.descricao || `Recibo ${r.recibo_numero}`,
    origem: r.tenantName || '—',
    tenantId: r.tenantId || null,
    tenantName: r.tenantId ? r.tenantName : null,
    cancelado: false,
    estornoDe: null,
    reciboId: r.id,
    reciboNumero: r.recibo_numero,
    espelhoDeRecibo: true,     // não conta no saldo bancário (o recibo é que conta)
    excluirDoSaldo: true,
    registadoPor: operatorName || null,
    createdAt: Date.now(),
  });

  r.outroRecebimentoId = doc.id;
  r.excluirDeContagem = true;   // a receita passa a ser contada pela entrada espelho
  r.contabilizadoEm = new Date().toISOString();
  r.contabilizadoPor = operatorName || null;
  await store.setDoc('receipts', r);
  return doc;
}
