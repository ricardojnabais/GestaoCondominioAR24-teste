/**
 * Saldo Bancário · v1.0.17
 *
 * Fórmulas:
 *   Para o ano do MARCO de início de gestão (`meta.config.dataInicioGestao`):
 *     saldoCalculado = saldoInicial(year) + Σ(receipts pós-marco, não-excluídos) +
 *                      Σ(outros pós-marco) − Σ(despesas pós-marco)
 *
 *   Para anos anteriores ao marco (puramente histórico):
 *     saldoCalculado = saldoInicial(year) + Σ(receipts year) + Σ(outros year) − Σ(despesas year)
 *     (sem filtro `excluirDoSaldo` · cálculo histórico tradicional)
 *
 *   Para anos posteriores ao marco:
 *     saldoCalculado = saldoInicial(year) + Σ(receipts year) + Σ(outros year) − Σ(despesas year)
 *     (todos os movimentos contam · são todos pós-marco)
 *
 *   v2.x · ESTORNOS (tipo/estornoDe) NUNCA contam para o saldo · são apenas
 *   documento de auditoria. Sem isto, cancelar um movimento subtraía a dobrar
 *   (o cancelado sai + o estorno somava negativo).
 */
import * as store from '../store/local-store.js';
import { formatMoney } from '../utils/format.js';

/** Um movimento é estorno se tem tipo 'estorno' ou aponta estornoDe. */
function ehEstorno(m) {
  return m?.tipo === 'estorno' || !!m?.estornoDe;
}

/** v2.13 · as despesas marcam a anulação em `cancelada` (recibos/outros usam `cancelado`). */
function ehCancelado(m) {
  return !!(m?.cancelado || m?.cancelada);
}

/**
 * Calcula o saldo bancário previsto para o ano dado.
 * @param {string|number} year
 * @returns {Promise<{saldo, receitas, despesas, saldoInicial, saldoConhecido, diferenca, marco}>}
 */
export async function calcularSaldo(year, opts = {}) {
  const yearStr = String(year);
  // v2.17 · opts.ateData ('YYYY-MM-DD'): saldo no fim desse dia (para a evolução mensal do Início)
  const ateData = opts.ateData || null;
  const meta = await store.getDoc('meta', 'config');
  const saldoConhecido = meta?.saldoConhecido || null;
  const dataInicio = meta?.dataInicioGestao || null;
  const anoMarco = dataInicio ? dataInicio.slice(0, 4) : null;
  const ehAnoMarco = (anoMarco === yearStr);

  // v2.15 · saldo inicial transitado. Se o ano não tem saldo inicial gravado
  // (o Fecho de Exercício grava-o) e é posterior ao ano do marco de gestão,
  // usa o saldo final calculado do ano anterior. Evita que 2027 arranque a 0 €.
  let saldoInicial = meta?.saldoInicial?.[yearStr];
  let saldoInicialEstimado = false;
  if (saldoInicial === undefined || saldoInicial === null) {
    if (anoMarco && Number(yearStr) > Number(anoMarco)) {
      saldoInicial = (await calcularSaldo(Number(yearStr) - 1)).saldo;
      saldoInicialEstimado = true;
    } else {
      saldoInicial = 0;
    }
  }

  // Carregar dados
  const allReceipts = await store.queryDocs('receipts', { ano: yearStr });
  // v2.15 · entradas "espelho" de um recibo não contam no saldo (o recibo é que conta)
  const allOutros = (await store.queryDocs('outrosRecebimentos', { ano: yearStr })).filter(o => !o.espelhoDeRecibo);
  const todasDespesas = await store.listDocs('pagamentosDespesa');
  const despesasAno = todasDespesas.filter(d => d.data && d.data.startsWith(yearStr));

  // Aplicar filtros segundo o ano em relação ao marco.
  // Em TODOS os casos, estornos são excluídos (não contam para o saldo).
  let receiptsValidos, outrosValidos, despesasValidas;
  if (ehAnoMarco) {
    // Tudo o que foi importado tem excluirDoSaldo=true · só contam emissões pós-go-live
    receiptsValidos = allReceipts.filter(r => !r.cancelado && !r.excluirDoSaldo && !ehEstorno(r));
    outrosValidos = allOutros.filter(o => !o.excluirDoSaldo && !ehEstorno(o));
    despesasValidas = despesasAno.filter(d => !ehCancelado(d) && !d.excluirDoSaldo && !ehEstorno(d));
  } else {
    // Ano histórico ou futuro · cálculo tradicional (ignora flag)
    receiptsValidos = allReceipts.filter(r => !r.cancelado && !ehEstorno(r));
    outrosValidos = allOutros.filter(o => !ehEstorno(o));
    despesasValidas = despesasAno.filter(d => !ehCancelado(d) && !ehEstorno(d));
  }

  if (ateData) {
    const ate = (m) => (m.data || '') <= ateData;
    receiptsValidos = receiptsValidos.filter(ate);
    outrosValidos = outrosValidos.filter(ate);
    despesasValidas = despesasValidas.filter(ate);
  }

  const totReceipts = receiptsValidos.reduce((s, r) => s + (r.valor_centimos || 0), 0);
  const totOutros = outrosValidos.reduce((s, o) => s + (o.valor_centimos || 0), 0);
  const totDespesas = despesasValidas.reduce((s, d) => s + (d.valor_centimos || 0), 0);

  const receitas = totReceipts + totOutros;
  const saldo = saldoInicial + receitas - totDespesas;

  // Diferença vs saldo conhecido (só se data conhecida for do mesmo ano)
  // v2.17 · a diferença compara o saldo real BPI com o saldo calculado NA MESMA DATA.
  // Antes comparava o saldo de 31/05 com o saldo calculado de hoje (todos os
  // movimentos até dezembro) → "o BPI tem mais 3742 € do que o esperado", falso.
  let diferenca = null;
  if (!ateData && saldoConhecido?.data?.startsWith(yearStr)) {
    const naData = await calcularSaldo(yearStr, { ateData: saldoConhecido.data });
    diferenca = saldoConhecido.total_centimos - naData.saldo;
  }

  return {
    saldo,
    receitas,
    despesas: totDespesas,
    saldoInicial,
    saldoInicialEstimado,   // v2.15 · true = transitado do ano anterior (ainda sem Fecho de Exercício)
    saldoConhecido,
    diferenca,
    marco: ehAnoMarco ? { dataInicio, ano: anoMarco } : null
  };
}

/**
 * Atualiza saldo real BPI (valor conhecido).
 */
export async function atualizarSaldoConhecido({ dataISO, total_centimos, contaOrdem_centimos, contaPoupanca_centimos, fonte, notas }) {
  const meta = (await store.getDoc('meta', 'config')) || { id: 'config' };
  meta.saldoConhecido = {
    data: dataISO,
    total_centimos,
    contaOrdem_centimos: contaOrdem_centimos ?? null,
    contaPoupanca_centimos: contaPoupanca_centimos ?? null,
    fonte: fonte || '',
    notas: notas || ''
  };
  await store.setDoc('meta', meta);
  return meta.saldoConhecido;
}

/**
 * v2.17 · Saldo no fim de cada mês, dos últimos `n` meses até ao mês corrente.
 * Começa no mês de início de gestão (antes disso não há saldo fiável na app).
 * @returns {Promise<Array<{mes:'YYYY-MM', saldo_centimos:number}>>}
 */
export async function evolucaoMensal(n = 12) {
  const meta = await store.getDoc('meta', 'config');
  const inicio = (meta?.dataInicioGestao || '').slice(0, 7) || null;
  const hoje = new Date();
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (inicio && mes < inicio) continue;
    const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    const ateData = `${mes}-${String(ultimo).padStart(2, '0')}`;
    const { saldo } = await calcularSaldo(d.getFullYear(), { ateData });
    out.push({ mes, saldo_centimos: saldo });
  }
  return out;
}


/**
 * v2.28.29 · Movimentos bancários do ano (o mesmo que Pagamentos › Situação bancária),
 * por ordem cronológica, com o saldo após cada movimento.
 * Usado pela Situação bancária e pelo Anexo II da ata.
 */
export async function movimentosAno(ano) {
  const anoStr = String(ano);
  const base = await calcularSaldo(anoStr);
  const filtroMarco = base.marco ? (m => !m.excluirDoSaldo) : (() => true);
  const receipts = (await store.queryDocs('receipts', { ano: anoStr })).filter(filtroMarco).map(r => ({
    id: r.id, data: r.data, descricao: r.descricao,
    detalhe: `${r.fraction || ''} · ${r.tenantName || ''} · RCB ${r.recibo_numero || ''}`,
    valor: r.valor_centimos, tipo: r.valor_centimos < 0 ? 'estorno' : 'recibo',
    sourceId: r.id, sourceCol: 'receipts', cancelado: r.cancelado,
  }));
  const outros = (await store.queryDocs('outrosRecebimentos', { ano: anoStr })).filter(o => !o.espelhoDeRecibo).filter(filtroMarco).map(o => ({
    id: 'o-' + o.id, data: o.data, descricao: o.descricao, detalhe: 'Outro recebimento',
    valor: o.valor_centimos, tipo: 'outro', sourceId: o.id, sourceCol: 'outrosRecebimentos',
  }));
  const despesasList = (await store.listDocs('pagamentosDespesa'))
    .filter(d => d.data && d.data.startsWith(anoStr))
    .filter(filtroMarco)
    // notas de crédito e despesas pagas só com crédito não movimentam o banco
    .filter(d => !d.notaCredito && (d.valor_centimos || 0) !== 0)
    .map(d => ({
      id: 'd-' + d.id, data: d.data, descricao: d.descricao,
      detalhe: d.estornoDe ? 'Estorno · reposição do pagamento' : `${d.fornecedor || 'Despesa'}${d.creditoUsado_centimos > 0 ? ` · + ${formatMoney(d.creditoUsado_centimos)} pagos com crédito` : ''}`,
      valor: d.estornoDe ? Math.abs(d.valor_centimos) : -Math.abs(d.valor_centimos),
      tipo: d.estornoDe ? 'estorno-despesa' : 'despesa',
      sourceId: d.id, sourceCol: 'pagamentosDespesa', cancelado: !!(d.cancelada || d.cancelado),
    }));
  const movimentos = [...receipts, ...outros, ...despesasList];
  movimentos.sort((a, b) => (a.data || '').localeCompare(b.data || '') || (a.id || '').localeCompare(b.id || ''));
  // saldo acumulado sobre TODOS os movimentos (o anulado conta e o estorno repõe-no)
  let acumulado = base.saldoInicial;
  movimentos.forEach(m => { acumulado += m.valor; m.saldoApos = acumulado; });
  return { ...base, movimentos };
}
