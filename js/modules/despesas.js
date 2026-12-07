/**
 * Despesas · CRUD com lógica de estorno (idêntico ao receipts).
 *
 * Cada despesa é UM documento. Quando se "cancela", cria-se um documento
 * de estorno com valor negativo e a despesa original fica marcada
 * como `cancelada = true`. Nunca se apaga.
 *
 * Numeração: as despesas não têm número sequencial obrigatório (não há
 * documento legal). O id Firestore é suficiente.
 */

import * as store from '../store/local-store.js';
import * as exercicio from './exercicio.js';
import { todayISO } from '../utils/format.js';

/**
 * Regista uma nova despesa.
 *
 * @param {Object} data
 * @param {string} data.rubricaId - obrigatório
 * @param {number} data.valor_centimos - obrigatório, > 0 (será negativizado para saldo)
 * @param {string} [data.data] - data ISO (default: hoje)
 * @param {string} [data.descricao] - texto livre
 * @param {string} [data.fornecedor] - quem recebeu
 * @param {string} [data.metodoPagamento] - 'transferencia' | 'debito' | 'mb' | 'cheque' | 'outro'
 * @param {string} operatorName - quem regista (para audit)
 */
export async function registar(data, operatorName) {
  // Validações
  if (!data.rubricaId) throw new Error('Falta a rúbrica.');
  // v2.28.19 · notas de crédito: valor_centimos = parte paga em DINHEIRO (pode ser 0 se
  // tudo for pago com crédito); creditoUsado_centimos = parte descontada ao crédito.
  const credito = Math.max(0, Math.round(data.creditoUsado_centimos || 0));
  const dinheiro = Math.round(data.valor_centimos || 0);
  if (dinheiro < 0 || (dinheiro + credito) <= 0) throw new Error('Valor inválido.');
  if (credito > 0) {
    const disp = await creditoDisponivel(data.rubricaId);
    if (credito > disp) throw new Error(`Crédito insuficiente nesta rúbrica: disponível ${(disp / 100).toFixed(2).replace('.', ',')} €.`);
  }

  const rubrica = await store.getDoc('rubricas', data.rubricaId);
  if (!rubrica) throw new Error('Rúbrica não encontrada.');

  const dataDespesa = data.data || todayISO();
  const ano = dataDespesa.split('-')[0];
  await exercicio.assertAberto(dataDespesa, 'registar despesas');  // v2.15

  const doc = {
    rubricaId: data.rubricaId,
    rubricaNome: rubrica.nome,
    ano,
    data: dataDespesa,
    valor_centimos: dinheiro,
    creditoUsado_centimos: credito,
    valorTotal_centimos: dinheiro + credito,
    descricao: data.descricao || rubrica.nome,
    fornecedor: data.fornecedor || rubrica.nome,
    metodoPagamento: data.metodoPagamento || 'transferencia',
    cancelada: false,
    estornoDe: null,
    registadoPor: operatorName || null,
    createdAt: Date.now()
  };

  return await store.setDoc('pagamentosDespesa', doc);
}

/**
 * Cancela uma despesa (cria estorno · NÃO apaga).
 * O estorno aparece como valor NEGATIVO da despesa (= entrada no saldo).
 */
export async function cancelar(despesaId, motivo, operatorName) {
  const original = await store.getDoc('pagamentosDespesa', despesaId);
  if (!original) throw new Error('Despesa não encontrada.');
  if (original.cancelada) throw new Error('Despesa já cancelada.');
  if (original.estornoDe) throw new Error('Não é possível cancelar um estorno.');
  await exercicio.assertAberto(original.data || original.ano, 'cancelar despesas');  // v2.15
  if (original.notaCredito) return cancelarNotaCredito(original, motivo, operatorName);

  // Marcar original
  original.cancelada = true;
  original.canceladaEm = Date.now();
  original.canceladaPor = operatorName || null;
  original.motivoCancelamento = motivo || 'Cancelada pelo administrador';
  await store.setDoc('pagamentosDespesa', original);

  // Criar registo de estorno
  const estorno = {
    rubricaId: original.rubricaId,
    rubricaNome: original.rubricaNome,
    ano: original.ano,
    data: todayISO(),
    valor_centimos: -original.valor_centimos,  // negativo = entrada no saldo
    creditoUsado_centimos: 0,                  // o crédito da original volta a ficar disponível (a original fica cancelada)
    descricao: `Estorno: ${original.descricao}. ${motivo || ''}`.trim(),
    fornecedor: original.fornecedor,
    metodoPagamento: original.metodoPagamento,
    cancelada: false,
    estornoDe: despesaId,
    registadoPor: operatorName || null,
    createdAt: Date.now()
  };
  return await store.setDoc('pagamentosDespesa', estorno);
}

/**
 * Lista despesas com filtros opcionais.
 */
export async function listar(filters = {}) {
  let all = await store.listDocs('pagamentosDespesa');

  if (filters.ano) all = all.filter(d => d.ano === filters.ano);
  if (filters.rubricaId) all = all.filter(d => d.rubricaId === filters.rubricaId);

  // Ordenar por data desc
  all.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  return all;
}

/**
 * Total gasto por ano (entradas - estornos).
 */
export async function totalAno(ano) {
  const all = await listar({ ano });
  return all.reduce((s, d) => s + (d.valor_centimos || 0), 0);
}

/**
 * Total gasto por ano agrupado por rúbrica.
 * @returns {Object} - { rubricaId: { nome, total } }
 */
export async function totalPorRubrica(ano) {
  const all = await listar({ ano });
  const agg = {};
  for (const d of all) {
    if (d.cancelada) continue;
    // v2.12 · o estorno (negativo) NÃO conta: o original cancelado já saiu da soma.
    // Sem isto, cada despesa cancelada era subtraída a dobrar (igual ao bug corrigido em saldo-banco.js).
    if (d.estornoDe || d.tipo === 'estorno') continue;
    if (d.notaCredito) continue;   // v2.28.19 · nota de crédito não é pagamento
    if (!agg[d.rubricaId]) agg[d.rubricaId] = { nome: d.rubricaNome, total: 0 };
    agg[d.rubricaId].total += d.valor_centimos;
  }
  return agg;
}

// ─────────────────────────── v2.28.19 · NOTAS DE CRÉDITO ───────────────────────────
//
// Uma nota de crédito (NC) é emitida por um fornecedor quando pagámos a mais. Fica guardada
// em `pagamentosDespesa` com `notaCredito: true`, `valor_centimos: 0` (não há movimento de
// dinheiro, por isso o saldo bancário, o orçamento e o fecho não mudam) e o valor do
// crédito em `credito_centimos`.
// O crédito é por RÚBRICA e passa de ano para ano até ser todo usado:
//   disponível = Σ NC válidas da rúbrica − Σ creditoUsado das despesas válidas da rúbrica.
// Uma despesa paga com crédito guarda em `valor_centimos` só a parte em dinheiro e em
// `creditoUsado_centimos` a parte descontada. Cancelar a despesa devolve o crédito.

const valida = (d) => !d.cancelada && !d.cancelado && !d.estornoDe && d.tipo !== 'estorno';

/** Regista uma nota de crédito numa rúbrica. */
export async function registarNotaCredito(data, operatorName) {
  if (!data.rubricaId) throw new Error('Falta a rúbrica.');
  const valor = Math.round(data.valor_centimos || 0);
  if (valor <= 0) throw new Error('Valor inválido.');
  const rubrica = await store.getDoc('rubricas', data.rubricaId);
  if (!rubrica) throw new Error('Rúbrica não encontrada.');
  const dataNC = data.data || todayISO();
  await exercicio.assertAberto(dataNC, 'registar notas de crédito');
  const doc = {
    notaCredito: true,
    rubricaId: data.rubricaId,
    rubricaNome: rubrica.nome,
    ano: dataNC.split('-')[0],
    data: dataNC,
    valor_centimos: 0,                 // sem saída nem entrada de dinheiro
    credito_centimos: valor,
    documento: (data.documento || '').trim() || null,
    descricao: (data.descricao || '').trim() || `Nota de crédito · ${rubrica.nome}`,
    fornecedor: (data.fornecedor || '').trim() || rubrica.nome,
    despesaOrigemId: data.despesaOrigemId || null,
    metodoPagamento: 'credito',
    cancelada: false,
    estornoDe: null,
    registadoPor: operatorName || null,
    createdAt: Date.now(),
  };
  return await store.setDoc('pagamentosDespesa', doc);
}

/** Cancela uma NC (só se o crédito ainda não tiver sido usado). */
async function cancelarNotaCredito(original, motivo, operatorName) {
  const disp = await creditoDisponivel(original.rubricaId);
  if (disp < (original.credito_centimos || 0)) {
    throw new Error('Esta nota de crédito já foi usada (total ou parcialmente). Cancela primeiro as despesas que a usaram.');
  }
  original.cancelada = true;
  original.canceladaEm = Date.now();
  original.canceladaPor = operatorName || null;
  original.motivoCancelamento = motivo || 'Cancelada pelo administrador';
  await store.setDoc('pagamentosDespesa', original);
  return await store.setDoc('pagamentosDespesa', {
    notaCredito: true,
    rubricaId: original.rubricaId,
    rubricaNome: original.rubricaNome,
    ano: original.ano,
    data: todayISO(),
    valor_centimos: 0,
    credito_centimos: -(original.credito_centimos || 0),
    descricao: `Anulação: ${original.descricao}. ${motivo || ''}`.trim(),
    fornecedor: original.fornecedor,
    metodoPagamento: 'credito',
    cancelada: false,
    estornoDe: original.id,
    registadoPor: operatorName || null,
    createdAt: Date.now(),
  });
}

/** Crédito disponível numa rúbrica (todas as datas). */
export async function creditoDisponivel(rubricaId) {
  const todas = await store.listDocs('pagamentosDespesa');
  let disp = 0;
  for (const d of todas) {
    if (d.rubricaId !== rubricaId || !valida(d)) continue;
    if (d.notaCredito) disp += d.credito_centimos || 0;
    else disp -= d.creditoUsado_centimos || 0;
  }
  return Math.max(0, disp);
}

/**
 * Resumo do crédito por rúbrica, para as listas e as análises.
 * @param {string} [ano] se indicado, calcula também o emitido e o usado nesse ano
 * @returns {Promise<{ porRubrica: Array<{rubricaId,nome,emitido,usado,disponivel,emitidoAno,usadoAno}>,
 *                     totais: {emitido,usado,disponivel,emitidoAno,usadoAno} }>}
 */
export async function creditosResumo(ano) {
  const a = ano ? String(ano) : null;
  const todas = await store.listDocs('pagamentosDespesa');
  const mapa = {};
  const linha = (d) => (mapa[d.rubricaId] ||= { rubricaId: d.rubricaId, nome: d.rubricaNome || '—', emitido: 0, usado: 0, disponivel: 0, emitidoAno: 0, usadoAno: 0 });
  for (const d of todas) {
    if (!valida(d)) continue;
    const doAno = a && String(d.ano || (d.data || '').slice(0, 4)) === a;
    if (d.notaCredito) {
      const l = linha(d); l.emitido += d.credito_centimos || 0; if (doAno) l.emitidoAno += d.credito_centimos || 0;
    } else if (d.creditoUsado_centimos > 0) {
      const l = linha(d); l.usado += d.creditoUsado_centimos; if (doAno) l.usadoAno += d.creditoUsado_centimos;
    }
  }
  const porRubrica = Object.values(mapa).map(l => ({ ...l, disponivel: Math.max(0, l.emitido - l.usado) }))
    .sort((x, y) => y.disponivel - x.disponivel || y.emitido - x.emitido);
  const totais = porRubrica.reduce((t, l) => {
    for (const k of ['emitido', 'usado', 'disponivel', 'emitidoAno', 'usadoAno']) t[k] += l[k];
    return t;
  }, { emitido: 0, usado: 0, disponivel: 0, emitidoAno: 0, usadoAno: 0 });
  return { porRubrica, totais };
}
