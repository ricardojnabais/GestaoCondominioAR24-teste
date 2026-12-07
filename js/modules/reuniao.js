/**
 * Preparação da Reunião de Condomínio · v2.12
 *
 * Agrega, num único objeto, TODOS os dados necessários para a Assembleia:
 *   1. Exercício do ano (receitas e despesas reais) vs orçamento aprovado
 *   2. Orçamento do ano seguinte (proposta)
 *   3. Quotas do ano · matriz fração × mês com estado (pago / atraso / ...)
 *   4. Pagamentos extraordinários (planos) · em aberto e em atraso
 *   5. Pagamentos em atraso por fração (dívidas arrastadas + quotas + prestações)
 *   6. Despesas mensais · matriz mês × rúbrica
 *   7. Situação bancária
 *
 * Usado pela página `admin/reuniao` e pelo export Excel (export-reuniao.js),
 * para que o ecrã e o ficheiro enviado aos condóminos mostrem os MESMOS números.
 *
 * Regras de contagem (coerentes com o resto da app):
 *   - Quotas ordinárias: receipts.valorPagoNoMes (2026 → ledger; outros anos → recibos).
 *   - Extraordinárias: prestações dos planos (valor pago por prestação), por mês de referência.
 *   - Outros recebimentos: não cancelados e não estornos.
 *   - Despesas: não canceladas e não estornos (o original cancelado já sai da soma).
 *   - Prestações: considera planos ATIVOS **e CONCLUÍDOS** (só ignora cancelados).
 *     Assim uma prestação por liquidar num plano já "concluído" nunca desaparece
 *     da lista de dívidas (a página "Em Aberto" só vê planos ativos).
 */

import * as store from '../store/local-store.js';
import * as receipts from './receipts.js';
import * as quotasLedger from './quotas-ledger.js';
import * as emAberto from './em-aberto.js';
import * as orcamento from './orcamento.js';
import * as saldoBanco from './saldo-banco.js';
import * as despesasMod from './despesas.js';

export const ANO_MINIMO = 2026; // a app só audita dados a partir de 2026 (igual a export-excel.js)
export const MESES_LBL = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

// ───────────────────────── ANOS ─────────────────────────

/** Anos de exercício que podem ser escolhidos (2026 … ano corrente). */
export function anosDisponiveis(hoje = new Date()) {
  const atual = hoje.getFullYear();
  const out = [];
  for (let a = Math.max(ANO_MINIMO, atual); a >= ANO_MINIMO; a--) out.push(String(a));
  return out;
}

/**
 * Ano por defeito: a reunião costuma ser no início do ano para fechar o ano anterior.
 * Jan–Mar → ano anterior (se ≥ 2026); resto do ano → ano corrente.
 */
export function anoPorDefeito(hoje = new Date()) {
  const atual = hoje.getFullYear();
  const ano = hoje.getMonth() <= 2 ? atual - 1 : atual;
  return String(Math.max(ANO_MINIMO, ano));
}

// ───────────────────────── HELPERS ─────────────────────────

function ehEstorno(m) { return m?.tipo === 'estorno' || !!m?.estornoDe; }

export { ordemFracao } from '../utils/format.js';
import { ordemFracao } from '../utils/format.js';

export function sortTenants(tenants) {
  return [...tenants].sort((a, b) => ordemFracao(a.fraction) - ordemFracao(b.fraction));
}

/** Valor efetivamente pago numa prestação (as antigas 'paga' não têm valorPago_centimos). */
function pagoPrestacao(p) {
  if (p.estado === 'paga') return Math.max(p.valor_centimos || 0, p.valorPago_centimos || 0);
  return p.valorPago_centimos || 0;
}

function mesRefAtual(hoje) {
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
}

/** Prestação vencida: mês de referência já passou, ou data prevista já passou. */
function prestacaoVencida(p, hoje) {
  if (p.dataPrevista) {
    const d = new Date(p.dataPrevista + 'T23:59:59');
    if (!isNaN(d)) return hoje > d;
  }
  if (p.mesReferencia) return p.mesReferencia < mesRefAtual(hoje);
  return p.estado === 'em_atraso';
}

// ───────────────────────── 1. EXERCÍCIO vs ORÇAMENTO ─────────────────────────

async function calcularExercicio(ano, tenants, prestacoes, planosMap, hoje) {
  const anoStr = String(ano);
  const meses = MESES_LBL.map((_, i) => `${anoStr}-${String(i + 1).padStart(2, '0')}`);

  // Quotas ordinárias recebidas (por mês de referência do ano)
  let quotasRecebidas = 0;
  for (const t of tenants) {
    for (const m of meses) quotasRecebidas += await receipts.valorPagoNoMes(t.id, m);
  }
  // v2.15 · regra de caixa: quotas deste ano pagas em anos seguintes saem deste exercício;
  // quotas de anos anteriores pagas este ano entram numa linha própria.
  const ajCaixa = await receipts.ajusteCaixaQuotas(anoStr);
  quotasRecebidas -= ajCaixa.recebidasDepois_centimos;
  const quotasAnteriores = ajCaixa.anteriores_centimos;

  // Quotas extraordinárias (prestações) recebidas com mês de referência no ano.
  // Planos históricos (importados do Excel): o pago acumulado por fração é limitado
  // à quota devida (valor total × permilagem), para não contar pagamentos marcados
  // em duplicado na importação.
  const extraPorPlano = {};
  let extraTemHistorico = false;
  const permMap = Object.fromEntries(tenants.map(t => [t.id, t.permilage || 0]));
  const porPlanoTenant = {};
  for (const p of prestacoes) {
    const plano = planosMap[p.planoId];
    if (!plano || plano.estado === 'cancelado' || p.estado === 'cancelada' || !p.mesReferencia) continue;
    const k = p.planoId + '|' + p.tenantId;
    (porPlanoTenant[k] ||= []).push(p);
  }
  for (const [k, lista] of Object.entries(porPlanoTenant)) {
    const [planoId, tenantId] = k.split('|');
    const plano = planosMap[planoId];
    let devido = (plano.historico && permMap[tenantId] && plano.valorTotal_centimos)
      ? Math.round(plano.valorTotal_centimos * permMap[tenantId] / 1000) : Infinity;
    lista.sort((a, b) => a.mesReferencia.localeCompare(b.mesReferencia));
    // v2.14 · só limita quando o pago excede a quota em mais de 2 € (duplicados de importação);
    // arredondamentos reais (ex.: 495,00 pagos para 494,69 devidos) contam por inteiro.
    const totalPago = lista.reduce((s, p) => s + pagoPrestacao(p), 0);
    if (totalPago <= devido + 200) devido = Infinity;
    let acum = 0, noAno = 0;
    for (const p of lista) {
      const antes = Math.min(acum, devido);
      acum += pagoPrestacao(p);
      const depois = Math.min(acum, devido);
      if (p.mesReferencia.startsWith(anoStr)) noAno += depois - antes;
    }
    if (noAno > 0) {
      extraPorPlano[planoId] = (extraPorPlano[planoId] || 0) + noAno;
      if (plano.historico) extraTemHistorico = true;
    }
  }
  const extraordinarias = Object.entries(extraPorPlano).map(([pid, v]) => ({
    planoId: pid, nome: planosMap[pid]?.nome || pid, valor_centimos: v,
  }));
  const totalExtra = extraordinarias.reduce((s, e) => s + e.valor_centimos, 0);

  // Outros recebimentos
  const outros = (await store.listDocs('outrosRecebimentos'))
    .filter(o => (o.ano === anoStr || (!o.ano && (o.data || '').startsWith(anoStr))) && !o.cancelado && !ehEstorno(o))
    .sort((a, b) => (a.data || '').localeCompare(b.data || ''))
    .map(o => ({ data: o.data, descricao: o.descricao, origem: o.origem, valor_centimos: o.valor_centimos || 0 }));
  const totalOutros = outros.reduce((s, o) => s + o.valor_centimos, 0);

  // Despesas válidas do ano
  const todas = await store.listDocs('pagamentosDespesa');
  const despesasAno = todas.filter(d =>
    (d.ano === anoStr || (d.data || '').startsWith(anoStr)) &&
    !d.cancelada && !d.cancelado && !ehEstorno(d));

  const rubricasDocs = await store.listDocs('rubricas');
  const nomeRub = Object.fromEntries(rubricasDocs.map(r => [r.id, r.nome]));

  const porRubrica = {};
  const mensal = {}; // rubricaId → [12]
  for (const d of despesasAno) {
    const rid = d.rubricaId || '_sem';
    porRubrica[rid] = (porRubrica[rid] || 0) + (d.valor_centimos || 0);
    const mi = parseInt((d.data || '').slice(5, 7), 10) - 1;
    if (!mensal[rid]) mensal[rid] = new Array(12).fill(0);
    if (mi >= 0 && mi < 12) mensal[rid][mi] += (d.valor_centimos || 0);
  }
  const totalDespesas = Object.values(porRubrica).reduce((s, v) => s + v, 0);

  // Orçamento do ano (previsto)
  const orc = await orcamento.obterAtivo(anoStr);
  const tot = orc ? orcamento.calcularTotais(orc) : null;

  const ids = new Set([
    ...Object.keys(orc?.despesas?.porRubrica || {}),
    ...Object.keys(porRubrica),
  ]);
  const linhasDespesa = [...ids].map(rid => {
    const orcado = orc?.despesas?.porRubrica?.[rid] || 0;
    const real = porRubrica[rid] || 0;
    let status;
    if (orcado === 0) status = real > 0 ? 'fora-orcamento' : 'sem-movimento';
    else if (real > orcado) status = 'ultrapassado';
    else if (real >= orcado * 0.8) status = 'alerta';
    else status = 'ok';
    return {
      rubricaId: rid,
      nome: nomeRub[rid] || (rid === '_sem' ? 'Sem rúbrica' : 'Rúbrica eliminada'),
      orcado_centimos: orcado,
      real_centimos: real,
      desvio_centimos: orcado - real,
      pct: orcado > 0 ? Math.round(real / orcado * 100) : null,
      status,
    };
  }).filter(l => l.orcado_centimos || l.real_centimos)
    .sort((a, b) => (b.orcado_centimos || b.real_centimos) - (a.orcado_centimos || a.real_centimos));

  // Despesas manuais do orçamento (sem rúbrica → sem "real" associado)
  for (const m of (orc?.despesas?.manuais || [])) {
    linhasDespesa.push({
      rubricaId: null, nome: m.descricao + ' (manual)',
      orcado_centimos: m.valor_centimos || 0, real_centimos: 0,
      desvio_centimos: m.valor_centimos || 0, pct: 0, status: 'manual',
    });
  }

  const receitasReais = quotasRecebidas + quotasAnteriores + totalExtra + totalOutros;
  const linhasReceita = [
    { nome: 'Quotas ordinárias', orcado_centimos: tot?.valorAnualQuotas || 0, real_centimos: quotasRecebidas },
    ...(quotasAnteriores ? [{ nome: 'Quotas de anos anteriores (recebidas neste ano)', orcado_centimos: null, real_centimos: quotasAnteriores }] : []),
    { nome: 'Quotas extraordinárias (planos)', orcado_centimos: null, real_centimos: totalExtra },
    { nome: 'Outras receitas', orcado_centimos: tot?.outrasReceitas || 0, real_centimos: totalOutros },
  ];

  // Matriz mensal de despesas (ordenada por total)
  const despesasMensais = Object.entries(mensal).map(([rid, arr]) => ({
    rubricaId: rid, nome: nomeRub[rid] || 'Sem rúbrica', meses: arr,
    total: arr.reduce((s, v) => s + v, 0),
  })).sort((a, b) => b.total - a.total);
  const totaisMes = new Array(12).fill(0);
  despesasMensais.forEach(l => l.meses.forEach((v, i) => { totaisMes[i] += v; }));
  const mesesComDespesa = totaisMes.filter(v => v !== 0).length;

  return {
    orcamento: orc ? {
      estado: orc.estado, versao: orc.versao, aprovadoEm: orc.aprovadoEm, aprovadoPor: orc.aprovadoPor,
      totais: tot, outrasReceitas: orc.outrasReceitas || [],
    } : null,
    receitas: {
      quotas_centimos: quotasRecebidas,
      quotasAnteriores_centimos: quotasAnteriores,   // v2.15
      extraordinarias, extra_centimos: totalExtra, extraTemHistorico,
      outros, outros_centimos: totalOutros,
      total_centimos: receitasReais,
      linhas: linhasReceita,
      orcadoTotal_centimos: tot?.receitasTotal || 0,
    },
    despesas: {
      total_centimos: totalDespesas,
      orcadoTotal_centimos: tot?.despesasTotal || 0,
      linhas: linhasDespesa,
    },
    // v2.28.19 · notas de crédito (não entram nas despesas: não houve dinheiro)
    creditos: await despesasMod.creditosResumo(anoStr).catch(() => null),
    resultado: {
      saldoInicial_centimos: tot?.saldoBancarioInicial ?? tot?.saldoInicial ?? 0,   // v2.28.24 · à ordem + poupança
      previsto_centimos: tot?.resultadoEsperado ?? null,
      real_centimos: (tot?.saldoBancarioInicial ?? tot?.saldoInicial ?? 0) + receitasReais - totalDespesas,
      exercicio_centimos: receitasReais - totalDespesas,
    },
    despesasMensais: {
      linhas: despesasMensais,
      totaisMes,
      total: totaisMes.reduce((s, v) => s + v, 0),
      mediaMensal: mesesComDespesa ? Math.round(totaisMes.reduce((s, v) => s + v, 0) / mesesComDespesa) : 0,
    },
  };
}

// ───────────────────────── 2. ORÇAMENTO DO ANO SEGUINTE ─────────────────────────

async function calcularOrcamentoSeguinte(anoSeg, tenants) {
  const orc = await orcamento.obterAtivo(anoSeg);
  if (!orc) return null;
  const totais = orcamento.calcularTotais(orc);
  const rubricasDocs = await store.listDocs('rubricas');
  const nomeRub = Object.fromEntries(rubricasDocs.map(r => [r.id, r.nome]));
  const qAnt = orc.quotas?.quotasMensaisAnoAnt || {};
  const qNov = orc.quotas?.quotasMensaisPorTenant || {};
  const quotas = tenants.map(t => ({
    tenantId: t.id, fraction: t.fraction, name: t.name, permilage: t.permilage || 0,
    mensalAnt_centimos: qAnt[t.id] || 0,
    mensal_centimos: qNov[t.id] || 0,
    anual_centimos: (qNov[t.id] || 0) * 12,
  }));
  const despesas = Object.entries(orc.despesas?.porRubrica || {})
    .filter(([, v]) => v)
    .map(([rid, v]) => ({
      nome: nomeRub[rid] || 'Rúbrica eliminada', valor_centimos: v,
      realizadoAnoAnt_centimos: orc.despesas?.realizadoAnoAnt?.[rid] ?? null,
    }))
    .sort((a, b) => b.valor_centimos - a.valor_centimos);
  for (const m of (orc.despesas?.manuais || [])) {
    despesas.push({ nome: m.descricao, valor_centimos: m.valor_centimos || 0, realizadoAnoAnt_centimos: null, manual: true, origem: m.origem || null, estado: orcamento.estadoLinha(orc, 'outras', m) });
  }
  return {
    ano: anoSeg, estado: orc.estado, versao: orc.versao,
    aprovadoEm: orc.aprovadoEm, aprovadoPor: orc.aprovadoPor,
    incrementoPct: orc.quotas?.incrementoPct || 0,
    totais, quotas, despesas,
    outrasReceitas: (orc.outrasReceitas || []).map(o => ({ ...o, estado: orcamento.estadoLinha(orc, 'outras', o) })),
    despesasRejeitadas: orc.assembleia?.seccoes?.despesas === 'rejeitado',
    observacoes: orc.observacoes || '',
  };
}

// ───────────────────────── 3. QUOTAS DO ANO ─────────────────────────

async function calcularQuotas(ano, tenants, orcAno, hoje) {
  const anoN = parseInt(ano, 10);
  const linhas = [];
  for (const t of tenants) {
    const quotaOrc = orcAno?.quotas?.quotasMensaisPorTenant?.[t.id] || 0;
    const quotaAtual = t.rentByYear?.[String(ano)] || quotaOrc;
    const meses = [];
    let pago = 0, esperadoAteHoje = 0, emAtraso = 0, ultimoPago = null, previstoAno = 0;
    for (let m = 1; m <= 12; m++) {
      const mref = `${ano}-${String(m).padStart(2, '0')}`;
      const quota = quotasLedger.quotaDoMes(t, mref) || quotaOrc;   // v2.28
      previstoAno += quota;
      const v = await receipts.valorPagoNoMes(t.id, mref);
      const estado = quotasLedger.estadoQuotaMes({ pago_centimos: v, quota_centimos: quota, ano: anoN, mes: m, hoje });
      pago += v;
      if (estado !== 'futuro') esperadoAteHoje += quota;
      // tolerância de 1 € (igual a em-aberto.js)
      const emFalta = (estado === 'atraso' && v < quota - 100) ? quota - v : 0;
      emAtraso += emFalta;
      if (v >= quota && quota > 0) ultimoPago = m;
      meses.push({ mref, pago_centimos: v, estado: emFalta > 0 ? 'atraso' : (estado === 'atraso' ? 'pago' : estado), emFalta_centimos: emFalta });
    }
    linhas.push({
      tenantId: t.id, fraction: t.fraction, name: t.name, inativo: !!t.inativoEm,
      quotaMensal_centimos: quotaAtual, meses,
      pago_centimos: pago,
      esperadoAteHoje_centimos: esperadoAteHoje,
      emAtraso_centimos: emAtraso,
      previstoAno_centimos: previstoAno,
      emDividaAteDez_centimos: Math.max(0, previstoAno - pago),
      ultimoMesPago: ultimoPago,
    });
  }
  const tot = (k) => linhas.reduce((s, l) => s + l[k], 0);
  return {
    linhas,
    totais: {
      quotaMensal_centimos: tot('quotaMensal_centimos'),
      pago_centimos: tot('pago_centimos'),
      esperadoAteHoje_centimos: tot('esperadoAteHoje_centimos'),
      emAtraso_centimos: tot('emAtraso_centimos'),
      previstoAno_centimos: tot('previstoAno_centimos'),
      emDividaAteDez_centimos: tot('emDividaAteDez_centimos'),
      porMes: MESES_LBL.map((_, i) => linhas.reduce((s, l) => s + l.meses[i].pago_centimos, 0)),
    },
  };
}

// ───────────────────────── 4. EXTRAORDINÁRIAS (PLANOS) ─────────────────────────

function calcularExtraordinarias(planosDocs, prestacoes, tenantsMap, hoje) {
  const out = [];
  for (const plano of planosDocs) {
    if (plano.estado === 'cancelado') continue;
    const prest = prestacoes.filter(p => p.planoId === plano.id && p.estado !== 'cancelada');
    if (prest.length === 0) continue;

    const porTenant = {};
    for (const p of prest) {
      const tid = p.tenantId;
      if (!porTenant[tid]) porTenant[tid] = { total: 0, pago: 0, atraso: 0, aVencer: 0, mesesAtraso: [], nAtraso: 0, nAVencer: 0 };
      const info = porTenant[tid];
      const valor = p.valor_centimos || 0;
      const pg = pagoPrestacao(p);
      const falta = p.estado === 'paga' ? 0 : Math.max(0, valor - pg);
      info.total += Math.max(valor, pg);
      info.pago += pg;
      if (falta > 0) {
        if (prestacaoVencida(p, hoje)) { info.atraso += falta; info.nAtraso++; if (p.mesReferencia) info.mesesAtraso.push(p.mesReferencia); }
        else { info.aVencer += falta; info.nAVencer++; }
      }
    }
    // Planos HISTÓRICOS (importados do Excel): as prestações não representam o
    // calendário real (pagamentos em bloco ficaram numa só prestação e meses sem
    // pagamento ficaram 'pendente'). Aí a dívida apura-se por fração:
    //   quota devida = valor total do plano × permilagem / 1000
    //   em falta     = quota devida − total pago (nunca negativo)
    // Ex.: Reparação Elevador 2025 · 1.º Dto → 472,95 − 282,00 = 190,95 €.
    if (plano.historico) {
      for (const [tid, info] of Object.entries(porTenant)) {
        const perm = tenantsMap[tid]?.permilage || 0;
        if (!perm || !plano.valorTotal_centimos) continue;
        const devido = Math.round(plano.valorTotal_centimos * perm / 1000);
        let falta = Math.max(0, devido - info.pago);
        if (falta < 200) falta = 0; // tolerância 2 € (arredondamentos da permilagem em planos 'manual')
        const atraso = Math.min(falta, info.atraso);
        info.total = devido;
        info.pago = Math.min(info.pago, devido);
        info.atraso = atraso;
        info.aVencer = falta - atraso;
        if (atraso === 0) { info.mesesAtraso = []; info.nAtraso = 0; }
        if (info.aVencer === 0) info.nAVencer = 0;
      }
    }

    const linhas = Object.entries(porTenant).map(([tid, i]) => ({
      tenantId: tid, fraction: tenantsMap[tid]?.fraction || '?', name: tenantsMap[tid]?.name || '?',
      total_centimos: i.total, pago_centimos: i.pago,
      atraso_centimos: i.atraso, aVencer_centimos: i.aVencer,
      emFalta_centimos: i.atraso + i.aVencer,
      nAtraso: i.nAtraso, nAVencer: i.nAVencer, mesesAtraso: i.mesesAtraso.sort(),
    })).sort((a, b) => ordemFracao(a.fraction) - ordemFracao(b.fraction));
    const soma = (k) => linhas.reduce((s, l) => s + l[k], 0);
    out.push({
      planoId: plano.id, nome: plano.nome, estado: plano.estado,
      dataInicio: plano.dataInicio, dataFim: plano.dataPrevisaoFim,
      valorTotal_centimos: plano.valorTotal_centimos || soma('total_centimos'),
      linhas,
      totais: {
        total_centimos: soma('total_centimos'), pago_centimos: soma('pago_centimos'),
        atraso_centimos: soma('atraso_centimos'), aVencer_centimos: soma('aVencer_centimos'),
        emFalta_centimos: soma('emFalta_centimos'),
      },
    });
  }
  // Planos com valores em falta primeiro; dentro disso, os mais recentes
  out.sort((a, b) => (b.totais.emFalta_centimos > 0) - (a.totais.emFalta_centimos > 0)
    || String(b.dataInicio || '').localeCompare(String(a.dataInicio || '')));
  return out;
}

// ───────────────────────── 5. PAGAMENTOS EM ATRASO (por fração) ─────────────────────────

function consolidarAtrasos(tenants, dividasArr, quotas, extraordinarias) {
  const porTenant = {};
  const get = (t) => {
    if (!porTenant[t.id]) porTenant[t.id] = {
      tenantId: t.id, fraction: t.fraction, name: t.name,
      arrastadas: [], arrastadas_centimos: 0,
      quotas_centimos: 0, mesesQuotas: [],
      extra: [], extraAtraso_centimos: 0, extraAVencer_centimos: 0,
    };
    return porTenant[t.id];
  };
  const tMap = Object.fromEntries(tenants.map(t => [t.id, t]));

  for (const d of dividasArr) {
    const t = tMap[d.tenantId] || { id: d.tenantId, fraction: d.fraction, name: d.tenantName };
    const e = get(t);
    e.arrastadas.push({ origem: d.origem, detalhe: d.detalhe, valor_centimos: d.valor_centimos || 0 });
    e.arrastadas_centimos += d.valor_centimos || 0;
  }
  for (const q of quotas.linhas) {
    if (q.emAtraso_centimos <= 0) continue;
    const e = get(tMap[q.tenantId]);
    e.quotas_centimos += q.emAtraso_centimos;
    e.mesesQuotas = q.meses.map((m, i) => (m.estado === 'atraso' ? MESES_LBL[i] : null)).filter(Boolean);
  }
  for (const plano of extraordinarias) {
    for (const l of plano.linhas) {
      if (l.emFalta_centimos <= 0) continue;
      const t = tMap[l.tenantId] || { id: l.tenantId, fraction: l.fraction, name: l.name };
      const e = get(t);
      e.extra.push({
        plano: plano.nome, atraso_centimos: l.atraso_centimos, aVencer_centimos: l.aVencer_centimos,
        mesesAtraso: l.mesesAtraso,
      });
      e.extraAtraso_centimos += l.atraso_centimos;
      e.extraAVencer_centimos += l.aVencer_centimos;
    }
  }
  const linhas = Object.values(porTenant).map(e => ({
    ...e,
    totalAtraso_centimos: e.arrastadas_centimos + e.quotas_centimos + e.extraAtraso_centimos,
    totalEmAberto_centimos: e.arrastadas_centimos + e.quotas_centimos + e.extraAtraso_centimos + e.extraAVencer_centimos,
  })).filter(e => e.totalEmAberto_centimos > 0)
    .sort((a, b) => b.totalAtraso_centimos - a.totalAtraso_centimos || ordemFracao(a.fraction) - ordemFracao(b.fraction));

  const soma = (k) => linhas.reduce((s, l) => s + l[k], 0);
  return {
    linhas,
    totais: {
      arrastadas_centimos: soma('arrastadas_centimos'),
      quotas_centimos: soma('quotas_centimos'),
      extraAtraso_centimos: soma('extraAtraso_centimos'),
      extraAVencer_centimos: soma('extraAVencer_centimos'),
      totalAtraso_centimos: soma('totalAtraso_centimos'),
      totalEmAberto_centimos: soma('totalEmAberto_centimos'),
      nFracoesAtraso: linhas.filter(l => l.totalAtraso_centimos > 0).length,
    },
  };
}

// ───────────────────────── API PRINCIPAL ─────────────────────────

/**
 * Prepara todos os dados da reunião para o ano de exercício `ano`.
 * @param {string|number} ano - ano de exercício (o orçamento seguinte é ano+1)
 * @param {{hoje?: Date}} [opts]
 */
export async function prepararDados(ano, opts = {}) {
  const hoje = opts.hoje || new Date();
  const anoStr = String(ano);
  const anoSeg = String(parseInt(anoStr, 10) + 1);

  const tenantsAll = sortTenants(await store.listDocs('tenants'));
  const tenants = tenantsAll.filter(t => !t.inativoEm);
  const tenantsMap = Object.fromEntries(tenantsAll.map(t => [t.id, t]));
  const planosDocs = await store.listDocs('planos');
  const planosMap = Object.fromEntries(planosDocs.map(p => [p.id, p]));
  const prestacoes = await store.listDocs('prestacoes');
  const orcAnoDoc = await orcamento.obterAtivo(anoStr);

  const exercicio = await calcularExercicio(anoStr, tenants, prestacoes, planosMap, hoje);
  const orcamentoSeguinte = await calcularOrcamentoSeguinte(anoSeg, tenants);
  const quotas = await calcularQuotas(anoStr, tenants, orcAnoDoc, hoje);
  const extraordinarias = calcularExtraordinarias(planosDocs, prestacoes, tenantsMap, hoje);
  const dividasArr = await emAberto.dividasArrastadas(parseInt(anoStr, 10));
  const atrasos = consolidarAtrasos(tenantsAll, dividasArr, quotas, extraordinarias);

  let banco = null;
  try {
    const s = await saldoBanco.calcularSaldo(anoStr);
    banco = {
      saldoCalculado_centimos: s.saldo, saldoInicial_centimos: s.saldoInicial,
      saldoConhecido: s.saldoConhecido || null, diferenca_centimos: s.diferenca,
    };
  } catch (e) { console.warn('[reuniao] saldo:', e); }

  const meta = await store.getDoc('meta', 'condominio');

  return {
    ano: anoStr, anoSeguinte: anoSeg,
    geradoEm: hoje.toISOString(),
    condominio: meta || null,
    tenants: tenants.map(t => ({ id: t.id, fraction: t.fraction, name: t.name, permilage: t.permilage || 0 })),
    exercicio, orcamentoSeguinte, quotas, extraordinarias, atrasos, banco,
    avisos: [
      ...(!exercicio.orcamento ? [`Não existe orçamento para ${anoStr} — o comparativo previsto vs real fica sem valores previstos.`] : []),
      ...(exercicio.orcamento && exercicio.orcamento.estado !== 'aprovado' ? [`O orçamento de ${anoStr} ainda está em rascunho.`] : []),
      ...(!orcamentoSeguinte ? [`Falta criar o orçamento de ${anoSeg} (obrigatório para a reunião).`] : []),
    ],
  };
}
