/**
 * Módulo Orçamento Anual · v2.
 *
 * Modelo:
 *   {
 *     id, ano, versao, estado, criadoEm/Por, aprovadoEm/Por,
 *     saldoInicial_centimos,
 *
 *     quotas: {
 *       incrementoPct,
 *       arredondamento: 'cent' | 'meio' | 'inteiro',
 *       quotasMensaisPorTenant: { tenantId → centimos },
 *       quotasMensaisAnoAnt:    { tenantId → centimos }
 *     },
 *
 *     outrasReceitas: [{ id, descricao, valor_centimos }],
 *
 *     despesas: {
 *       incrementoPctMassa,
 *       porRubrica:  { rubricaId → centimos anuais },
 *       realizadoAnoAnt: { rubricaId → centimos anuais },
 *       manuais: [{ id, descricao, valor_centimos }]
 *     },
 *
 *     fundoReserva_centimos (= saldo da conta poupança a 1 de janeiro, v2.28.24), observacoes
 *   }
 *
 * Versionamento: rascunho → aprovado → arquivado (rever = v+1).
 * Aprovar aplica automaticamente quotas a tenant.rentByYear[ano].
 */

import * as store from '../store/local-store.js';
import * as exercicio from './exercicio.js';
import * as rubricas from './rubricas.js';
import * as despesas from './despesas.js';
import * as quotasLedger from './quotas-ledger.js';
import { compararFracao } from '../utils/format.js';

function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// ───────────────────────── ANOS DISPONÍVEIS ─────────────────────────

export function anosDisponiveis() {
  const atual = new Date().getFullYear();
  return [String(atual), String(atual + 1)];
}

export function anoPorDefeito() {
  return String(new Date().getFullYear() + 1);
}

// ───────────────────────── CRUD ─────────────────────────

export async function obterAtivo(ano) {
  const todos = await store.queryDocs('orcamentos', { ano });
  return todos.find(o => o.estado !== 'arquivado') || null;
}

export async function criarRascunho(ano, operatorName) {
  const existente = await obterAtivo(ano);
  if (existente) {
    if (existente.estado === 'rascunho') return existente;
    throw new Error('Já existe orçamento aprovado para este ano. Use "Editar como nova versão".');
  }
  const base = await prepararBaseDoAnoAnterior(ano);
  const novo = {
    id: `orc-${ano}-${uid().slice(0, 8)}`,
    ano,
    versao: 1,
    estado: 'rascunho',
    criadoEm: Date.now(),
    criadoPor: operatorName || null,
    aprovadoEm: null,
    aprovadoPor: null,
    saldoInicial_centimos: 0,
    quotas: {
      incrementoPct: 0,
      arredondamento: 'inteiro',
      quotasMensaisAnoAnt: base.quotasAnoAnt,
      quotasMensaisPorTenant: { ...base.quotasAnoAnt }
    },
    outrasReceitas: [],
    despesas: {
      incrementoPctMassa: 0,
      realizadoAnoAnt: base.despesasRealizadoAnoAnt,
      porRubrica: { ...base.despesasPorRubricaPrev },
      manuais: []
    },
    fundoReserva_centimos: 0,
    observacoes: ''
  };
  return await store.setDoc('orcamentos', novo);
}

async function prepararBaseDoAnoAnterior(ano) {
  const anoAnt = String(parseInt(ano, 10) - 1);
  const tenants = await store.listDocs('tenants');
  const quotasAnoAnt = {};
  for (const t of tenants) {
    let valor = t.rentByYear?.[anoAnt];
    if (!valor && t.rentByYear) {
      const anos = Object.keys(t.rentByYear).map(Number).sort((a, b) => b - a);
      for (const y of anos) {
        if (y < parseInt(ano, 10)) {
          valor = t.rentByYear[String(y)];
          if (valor) break;
        }
      }
    }
    quotasAnoAnt[t.id] = valor || 0;
  }

  const rubsAtivas = await rubricas.listar();
  const totaisAnoAnt = await despesas.totalPorRubrica(anoAnt);
  const despesasRealizadoAnoAnt = {};
  const despesasPorRubricaPrev = {};
  for (const r of rubsAtivas) {
    if (r.terminadaEm) continue;
    const realizado = totaisAnoAnt[r.id]?.total || 0;
    despesasRealizadoAnoAnt[r.id] = realizado;
    despesasPorRubricaPrev[r.id] = realizado;
  }
  return { quotasAnoAnt, despesasRealizadoAnoAnt, despesasPorRubricaPrev };
}

export async function editarComoNovaVersao(ano, operatorName) {
  const aprovado = await obterAtivo(ano);
  if (!aprovado || aprovado.estado !== 'aprovado') {
    throw new Error('Só orçamentos aprovados podem ser revistos.');
  }
  aprovado.estado = 'arquivado';
  aprovado.arquivadoEm = Date.now();
  await store.setDoc('orcamentos', aprovado);
  const novo = {
    ...aprovado,
    id: `orc-${aprovado.ano}-${uid().slice(0, 8)}`,
    versao: (aprovado.versao || 1) + 1,
    estado: 'rascunho',
    criadoEm: Date.now(),
    criadoPor: operatorName || null,
    aprovadoEm: null,
    aprovadoPor: null
  };
  delete novo.arquivadoEm;
  return await store.setDoc('orcamentos', novo);
}

export async function atualizar(orcamentoId, updates) {
  const orc = await store.getDoc('orcamentos', orcamentoId);
  if (!orc) throw new Error('Orçamento não encontrado.');
  if (orc.estado !== 'rascunho') throw new Error('Apenas rascunhos são editáveis.');
  const merged = { ...orc, ...updates, id: orc.id, estado: 'rascunho' };
  return await store.setDoc('orcamentos', merged);
}

/**
 * v2.28 · Simula a aprovação: compara a quota nova de cada condómino com a atual
 * (provisória) e calcula a diferença a acertar se o efeito for retroativo.
 * @param {object} opts { efeito: 'retroativo' | 'desde', desdeMes: 1..12 }
 * @returns {Promise<{linhas, erros, efeito, desdeMes, totalDiferenca_centimos}>}
 */
export async function simularAprovacao(orcamentoId, opts = {}) {
  const orc = await store.getDoc('orcamentos', orcamentoId);
  if (!orc) throw new Error('Orçamento não encontrado.');
  const ano = String(orc.ano);
  const efeito = opts.efeito === 'desde' ? 'desde' : 'retroativo';
  const desdeMes = efeito === 'desde' ? Math.min(12, Math.max(1, parseInt(opts.desdeMes, 10) || 1)) : 1;
  const novas = orc.quotas?.quotasMensaisPorTenant || {};
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm)
    .sort((a, b) => compararFracao(a.fraction, b.fraction));
  const ledger = await quotasLedger.getLedger(ano);

  const linhas = [], erros = [];
  let totalDiferenca = 0;
  for (const t of tenants) {
    if (novas[t.id] === undefined) continue;
    const nova = novas[t.id] || 0;
    const atual = t.rentByYear?.[ano] || 0;
    if (atual && nova < atual) {
      erros.push(`${t.fraction}: a quota nova (${eur(nova)}) é inferior à atual (${eur(atual)}). As quotas não podem descer.`);
    }
    if (efeito === 'desde' && desdeMes > 1 && t.rentChangeByYear?.[ano] && nova !== atual) {
      erros.push(`${t.fraction}: já tem uma alteração de quota em ${ano}. Para mudar de novo, usa "retroativo a janeiro".`);
    }
    // diferença a acertar = meses já pagos (total ou parcialmente) que passam a valer a quota nova
    let diferenca = 0; const meses = [];
    if (nova > atual) {
      const pags = ledger?.pagamentos?.[t.id] || {};
      for (let m = desdeMes; m <= 12; m++) {
        const mref = `${ano}-${String(m).padStart(2, '0')}`;
        const pago = pags[mref] || 0;
        if (pago > 0 && pago < nova) { diferenca += nova - pago; meses.push(mref); }
      }
    }
    totalDiferenca += diferenca;
    linhas.push({ tenantId: t.id, fraction: t.fraction, name: t.name, atual, nova, diferenca_centimos: diferenca, mesesComDiferenca: meses });
  }
  return { ano, efeito, desdeMes, linhas, erros, totalDiferenca_centimos: totalDiferenca };
}

/**
 * Aprova o orçamento e aplica as quotas.
 * @param {object} opts { efeito: 'retroativo' (default) | 'desde', desdeMes }
 *  - retroativo: a quota nova vale para todos os meses do ano (meses já pagos ficam
 *    com diferença a pagar).
 *  - desde: os meses anteriores a `desdeMes` mantêm a quota provisória.
 */
export async function aprovar(orcamentoId, operatorName, opts = {}) {
  const orc = await store.getDoc('orcamentos', orcamentoId);
  if (!orc) throw new Error('Orçamento não encontrado.');
  if (orc.estado !== 'rascunho') throw new Error('Apenas rascunhos podem ser aprovados.');
  const sim = await simularAprovacao(orcamentoId, opts);
  if (sim.erros.length) throw new Error(sim.erros.join('\n'));

  orc.estado = 'aprovado';
  orc.aprovadoEm = Date.now();
  orc.aprovadoPor = operatorName || null;
  orc.efeitoQuotas = { tipo: sim.efeito, desdeMes: sim.desdeMes };
  await store.setDoc('orcamentos', orc);
  await aplicarQuotasAosTenants(orc, sim, operatorName);
  // v2.15 · se o ano tinha quotas provisórias (copiadas no fecho), passam a aprovadas
  try { await exercicio.marcarQuotasAprovadas(orc.ano, operatorName); }
  catch (e) { console.warn('[orcamento] marcarQuotasAprovadas:', e); }
  return { orcamento: orc, simulacao: sim };
}

async function aplicarQuotasAosTenants(orc, sim, operatorName) {
  const ano = String(orc.ano);
  const quotas = orc.quotas?.quotasMensaisPorTenant || {};
  const tenants = await store.listDocs('tenants');
  for (const t of tenants) {
    if (quotas[t.id] === undefined) continue;
    const nova = quotas[t.id];
    const atual = t.rentByYear?.[ano] || 0;
    t.rentByYear = { ...(t.rentByYear || {}), [ano]: nova };
    const alteracoes = { ...(t.rentChangeByYear || {}) };
    if (sim.efeito === 'desde' && sim.desdeMes > 1 && atual && nova !== atual) {
      alteracoes[ano] = {
        desdeMes: sim.desdeMes, anterior: atual,
        alteradoEm: new Date().toISOString(), alteradoPor: operatorName || null,
        origem: `orçamento ${ano} v${orc.versao || 1}`,
      };
    } else if (sim.efeito === 'retroativo') {
      delete alteracoes[ano];   // vale para o ano todo
    }
    t.rentChangeByYear = alteracoes;
    await store.setDoc('tenants', t);
  }
}

function eur(c) { return ((c || 0) / 100).toFixed(2).replace('.', ',') + ' €'; }

export async function descartarRascunho(orcamentoId) {
  const orc = await store.getDoc('orcamentos', orcamentoId);
  if (!orc) return;
  if (orc.estado !== 'rascunho') throw new Error('Apenas rascunhos podem ser descartados.');
  await store.deleteDoc('orcamentos', orcamentoId);
}

// ───────────────────────── CÁLCULOS ─────────────────────────

export function calcularQuotaComIncremento(quotaBase_centimos, incrementoPct, arredondamento) {
  const sem = quotaBase_centimos * (1 + (incrementoPct || 0) / 100);
  switch (arredondamento) {
    case 'inteiro': return Math.round(sem / 100) * 100;
    case 'meio':    return Math.round(sem / 50) * 50;
    case 'cent':
    default:        return Math.round(sem);
  }
}

export function recalcularQuotas(orc) {
  const base = orc.quotas?.quotasMensaisAnoAnt || {};
  const pct = orc.quotas?.incrementoPct || 0;
  const arr = orc.quotas?.arredondamento || 'inteiro';
  const out = {};
  for (const [tid, val] of Object.entries(base)) {
    out[tid] = calcularQuotaComIncremento(val, pct, arr);
  }
  return out;
}

export function recalcularDespesas(orc) {
  const base = orc.despesas?.realizadoAnoAnt || {};
  const pct = orc.despesas?.incrementoPctMassa || 0;
  const out = {};
  for (const [rid, val] of Object.entries(base)) {
    out[rid] = Math.round(val * (1 + pct / 100));
  }
  // v2.28.23 · rúbricas novas (sem realizado no ano anterior) mantêm o valor escrito
  for (const [rid, val] of Object.entries(orc.despesas?.porRubrica || {})) {
    if (!(rid in out)) out[rid] = val;
  }
  return out;
}

/**
 * v2.28.23 · Contexto do ano anterior para preparar o orçamento:
 * orçamentado (versão aprovada) e realizado até hoje, por rúbrica.
 */
export async function contextoAnoAnterior(ano) {
  const anoAnt = String(parseInt(ano, 10) - 1);
  const todos = await store.queryDocs('orcamentos', { ano: anoAnt });
  const aprovado = todos.filter(o => o.estado === 'aprovado').sort((a, b) => (b.versao || 0) - (a.versao || 0))[0] || null;
  const totais = await despesas.totalPorRubrica(anoAnt);
  const realizado = {};
  for (const [rid, t] of Object.entries(totais)) realizado[rid] = t.total || 0;
  return {
    anoAnt,
    temOrcamento: !!aprovado,
    orcado: { ...(aprovado?.despesas?.porRubrica || {}) },
    orcadoManuais_centimos: (aprovado?.despesas?.manuais || []).reduce((s, m) => s + (m.valor_centimos || 0), 0),
    realizado,
  };
}

/**
 * v2.28.27 · Estado de uma linha do orçamento face à assembleia.
 * 'rejeitado' → secção rejeitada (não conta nos totais) · 'assembleia' → acrescentada
 * por um ponto aprovado na reunião · null → normal.
 */
export function estadoLinha(orc, seccao, linha) {
  if (linha?.origem) return 'assembleia';
  return orc?.assembleia?.seccoes?.[seccao] === 'rejeitado' ? 'rejeitado' : null;
}

export function calcularTotais(orc) {
  const secAsm = orc.assembleia?.seccoes || {};
  // Quotas rejeitadas em assembleia → mantêm-se as do ano anterior (provisórias)
  const quotasMensais = secAsm.quotas === 'rejeitado'
    ? (orc.quotas?.quotasMensaisAnoAnt || {})
    : (orc.quotas?.quotasMensaisPorTenant || {});
  const totalMensalQuotas = Object.values(quotasMensais).reduce((s, v) => s + (v || 0), 0);
  const valorAnualQuotas = totalMensalQuotas * 12;
  const conta = (sec, l) => estadoLinha(orc, sec, l) === 'rejeitado' ? 0 : (l.valor_centimos || 0);
  const outrasReceitas = (orc.outrasReceitas || [])
    .reduce((s, r) => s + conta('outras', r), 0);
  const receitasTotal = valorAnualQuotas + outrasReceitas;
  const despesasPorRub = secAsm.despesas === 'rejeitado' ? 0 : Object.values(orc.despesas?.porRubrica || {})
    .reduce((s, v) => s + (v || 0), 0);
  const despesasManuais = (orc.despesas?.manuais || [])
    .reduce((s, m) => s + conta('outras', m), 0);
  const despesasTotal = despesasPorRub + despesasManuais;
  // v2.28.24 · o antigo "Fundo de reserva" é o saldo da CONTA POUPANÇA a 1 de janeiro
  // (campo fundoReserva_centimos mantido por compatibilidade). Não é uma despesa:
  // soma ao saldo da conta à ordem para dar o saldo bancário inicial.
  const saldoInicial = orc.saldoInicial_centimos || 0;       // conta à ordem a 1 de janeiro
  const saldoPoupanca = orc.fundoReserva_centimos || 0;      // conta poupança a 1 de janeiro
  const fundoReserva = saldoPoupanca;                        // nome antigo (compatibilidade)
  const saldoBancarioInicial = saldoInicial + saldoPoupanca;
  const resultadoEsperado = saldoBancarioInicial + receitasTotal - despesasTotal;
  return {
    saldoInicial, saldoPoupanca, saldoBancarioInicial, valorAnualQuotas, totalMensalQuotas, outrasReceitas,
    receitasTotal, despesasPorRub, despesasManuais, despesasTotal,
    fundoReserva, resultadoEsperado
  };
}

// ───────────────────────── EXECUÇÃO (Análise) ─────────────────────────

export async function execucaoPorRubrica(ano) {
  const orc = await obterAtivo(ano);
  if (!orc || orc.estado === 'rascunho') return [];
  const realizadoPorRub = await despesas.totalPorRubrica(ano);
  const listaRub = await rubricas.listar();
  const mapaNomes = Object.fromEntries(listaRub.map(r => [r.id, r.nome]));
  const linhas = [];
  const todosIds = new Set([
    ...Object.keys(orc.despesas?.porRubrica || {}),
    ...Object.keys(realizadoPorRub)
  ]);
  for (const rubId of todosIds) {
    const orcado = orc.despesas?.porRubrica?.[rubId] || 0;
    const realizado = realizadoPorRub[rubId]?.total || 0;
    const pct = orcado > 0 ? Math.round(realizado / orcado * 100) : null;
    let status;
    if (orcado === 0) status = realizado > 0 ? 'fora-orcamento' : 'sem-movimento';
    else if (realizado > orcado) status = 'ultrapassado';
    else if (realizado >= orcado * 0.8) status = 'alerta';
    else status = 'ok';
    linhas.push({
      rubricaId: rubId,
      nome: mapaNomes[rubId] || realizadoPorRub[rubId]?.nome || 'Rúbrica eliminada',
      orcado_centimos: orcado,
      realizado_centimos: realizado,
      diferenca_centimos: orcado - realizado,
      percentagem: pct,
      status
    });
  }
  const ordem = { 'ultrapassado': 0, 'fora-orcamento': 1, 'alerta': 2, 'ok': 3, 'sem-movimento': 4 };
  linhas.sort((a, b) => {
    const oa = ordem[a.status], ob = ordem[b.status];
    if (oa !== ob) return oa - ob;
    return b.realizado_centimos - a.realizado_centimos;
  });
  return linhas;
}

/**
 * Receitas realizadas de um ano (execução do orçamento).
 *  - Ano de arranque da app (ano de `dataInicioGestao`, i.e. 2026): soma das quotas
 *    do ano (registo de quotas, inclui os meses anteriores à app) + outras receitas
 *    (apoio CMA). Os recibos históricos de jan–mai não servem de base.
 *  - Anos seguintes: todos os recebimentos do ano (recibos de quotas, planos e
 *    outros + outras receitas), sem cancelados nem estornos.
 */
export async function receitasRealizadas(ano) {
  const a = String(ano);
  const anoDe = d => String(d.ano ?? (d.data || '').slice(0, 4));
  const meta = await store.getDoc('meta', 'config').catch(() => null);
  const anoArranque = (meta?.dataInicioGestao || '').slice(0, 4);

  const recibos = (await store.listDocs('receipts'))
    .filter(r => anoDe(r) === a && !r.cancelado && !r.estornoDe && r.tipo !== 'estorno'
      && !r.excluirDeContagem && !r.auditoria && (r.valor_centimos || 0) > 0);
  const outros = (await store.listDocs('outrosRecebimentos'))
    .filter(o => anoDe(o) === a && !o.cancelado && !o.estornoDe && (o.valor_centimos || 0) > 0);
  const soma = l => l.reduce((s, x) => s + (x.valor_centimos || 0), 0);

  if (a === anoArranque) {
    const quotas = await quotasLedger.totalRecebidoAno(a);
    const recOutros = recibos.filter(r => ['outro', 'recebimento'].includes(r.tipo));
    return quotas + soma(outros) + soma(recOutros);
  }
  return soma(recibos) + soma(outros);
}

export async function execucaoSumario(ano) {
  const orc = await obterAtivo(ano);
  if (!orc) return null;
  const totais = calcularTotais(orc);
  const realizadoDespesas = await despesas.totalAno(ano);
  const realizadoReceitas = await receitasRealizadas(ano);
  return {
    estado: orc.estado,
    versao: orc.versao,
    aprovadoEm: orc.aprovadoEm,
    aprovadoPor: orc.aprovadoPor,
    receitas: {
      orcado: totais.receitasTotal,
      realizado: realizadoReceitas,
      pct: totais.receitasTotal > 0 ? Math.round(realizadoReceitas / totais.receitasTotal * 100) : null
    },
    despesas: {
      orcado: totais.despesasTotal,
      realizado: realizadoDespesas,
      pct: totais.despesasTotal > 0 ? Math.round(realizadoDespesas / totais.despesasTotal * 100) : null
    },
    fundoReserva: totais.fundoReserva,
    saldoInicial: totais.saldoInicial,
    saldoPoupanca: totais.saldoPoupanca,
    saldoBancarioInicial: totais.saldoBancarioInicial,
    resultadoEsperado: totais.resultadoEsperado,
    resultadoReal: totais.saldoBancarioInicial + realizadoReceitas - realizadoDespesas
  };
}

export async function historicoVersoes(ano) {
  const list = await store.queryDocs('orcamentos', { ano });
  return list.sort((a, b) => (b.versao || 1) - (a.versao || 1));
}
