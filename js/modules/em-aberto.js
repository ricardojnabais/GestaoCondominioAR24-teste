/**
 * Em Aberto · cálculos para a vista admin.
 * Atualizado v1.0.14 · 3 dimensões só:
 *   1. dividas arrastadas (meta.config.dividasAnoAnterior)
 *   2. quotas em atraso do ano corrente (calc dinâmico via mesReferencia)
 *   3. prestações em atraso (planos ativos, estado!=paga)
 */

import * as store from '../store/local-store.js';
import * as quotasLedger from './quotas-ledger.js';

/**
 * Dívidas arrastadas de anos anteriores.
 *  1. Explícitas, registadas em meta.config.dividasAnoAnterior[ano] (dívidas antigas importadas).
 *  2. v2.15 · CALCULADAS a partir do ledger de cada ano anterior >= 2026
 *     (quota esperada − pago). Calculadas, não guardadas: quando alguém paga
 *     em 2027 um mês de 2026, o ledger 2026 é atualizado e a dívida desce sozinha.
 */
export async function dividasArrastadas(anoCorrente = new Date().getFullYear()) {
  const config = await store.getDoc('meta', 'config');
  // v2.28.32 · as dívidas antigas registadas num ano (ex.: as de 2025, registadas em 2026)
  // continuam a contar nos anos seguintes até serem pagas — antes só apareciam nesse ano.
  // Dívidas incluídas num acordo de pagamento ou já liquidadas saem daqui.
  const out = [];
  for (const [chave, porT] of Object.entries(config?.dividasAnoAnterior || {})) {
    if (chave > String(anoCorrente)) continue;
    for (const d of Object.values(porT || {})) {
      if (d.acordoId || !((d.valor_centimos || 0) > 0)) continue;
      out.push({
        anoChave: chave,
        tenantId: d.tenantId,
        tenantName: d.tenantName,
        fraction: d.fraction,
        valor_centimos: d.valor_centimos,
        origem: d.origem || `Dívida ano anterior`,
        detalhe: d.detalhe || '',
      });
    }
  }

  const tenants = await store.listDocs('tenants');
  const hoje = new Date();
  const emAcordo = await mesesEmAcordo();
  for (let y = quotasLedger.ANO_LEDGER_MIN; y < Number(anoCorrente); y++) {
    const atrasos = (await atrasoDoAno(String(y), tenants, hoje, emAcordo)).filter(a => a.totalEmFalta > 0);
    for (const a of atrasos) {
      out.push({
        tenantId: a.tenantId,
        tenantName: a.tenantName,
        fraction: a.fraction,
        valor_centimos: a.totalEmFalta,
        origem: `Quotas ${y} em falta`,
        detalhe: a.mesesFalta.map(m => MES_ABREV[m - 1]).join(', ') + ` ${y}`,
        calculada: true,
        ano: String(y),
        mesesFaltaRef: a.mesesFaltaRef,
      });
    }
  }
  return out;
}

const MES_ABREV = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];

/** Matriz de cobertura (tenantId → 'YYYY-MM' → cêntimos pagos) de um ano. */
async function coberturaDoAno(anoStr) {
  const cobertura = {};
  // v1.0.35/v2.15 · anos com ledger (>= 2026) vêm SEMPRE do ledger desse ano.
  if (quotasLedger.anoTemLedger(anoStr)) {
    const ledger = await quotasLedger.getLedger(anoStr);
    if (ledger?.pagamentos) {
      for (const [tid, meses] of Object.entries(ledger.pagamentos)) {
        cobertura[tid] = { ...meses };
      }
    }
  } else {
    const receipts = await store.listDocs('receipts');
    receipts.forEach(r => {
      if (r.excluirDeContagem) return;
      if (r.cancelado || r.tipo !== 'quota') return;
      if (!Array.isArray(r.mesReferencia) || r.mesReferencia.length === 0) return;
      const valPorMes = ((r.valor_centimos || 0) - (r.componentesTotal_centimos || 0)) / r.mesReferencia.length;
      r.mesReferencia.forEach(mref => {
        if (!cobertura[r.tenantId]) cobertura[r.tenantId] = {};
        cobertura[r.tenantId][mref] = (cobertura[r.tenantId][mref] || 0) + valPorMes;
      });
    });
  }
  return cobertura;
}

/** v2.28.31 · meses de quotas que estão dentro de acordos de pagamento ativos: { tenantId: Set(mref) } */
async function mesesEmAcordo() {
  const out = {};
  for (const p of await store.listDocs('planos')) {
    if (p.tipo !== 'acordo' || p.estado !== 'ativo') continue;
    for (const it of p.itens || []) {
      if (it.tipo !== 'quotas') continue;
      if (!out[p.tenantId]) out[p.tenantId] = new Set();
      (it.meses || []).forEach(m => out[p.tenantId].add(m));
    }
  }
  return out;
}

/** Quotas em atraso de UM ano (meses já vencidos, regra do dia 8). */
async function atrasoDoAno(anoStr, tenants, hoje, emAcordo = {}) {
  const ano = Number(anoStr);
  const cobertura = await coberturaDoAno(anoStr);
  const resultado = [];
  for (const t of tenants) {
    if (t.inativoEm) continue;
    const quotaMensal = t.rentByYear?.[anoStr];
    if (!quotaMensal) continue;

    let totalEmFalta = 0;
    const mesesFalta = [];
    const mesesFaltaRef = [];
    for (let m = 1; m <= 12; m++) {
      const mref = `${anoStr}-${String(m).padStart(2, '0')}`;
      if (emAcordo[t.id]?.has(mref)) continue;
      const pago = cobertura[t.id]?.[mref] || 0;
      // v1.0.40 · só é "em atraso" depois do dia 8.
      const quotaMes = quotasLedger.quotaDoMes(t, mref);   // v2.28 · quota pode mudar a meio do ano
      const estado = quotasLedger.estadoQuotaMes({
        pago_centimos: pago, quota_centimos: quotaMes, ano, mes: m, hoje,
      });
      if (estado === 'atraso' && pago < quotaMes - 100) { // tolerância 1€
        totalEmFalta += quotaMes - pago;
        mesesFalta.push(m);
        mesesFaltaRef.push(mref);
      }
    }
    if (totalEmFalta > 0) {
      resultado.push({
        tenantId: t.id, tenantName: t.name, fraction: t.fraction,
        totalEmFalta, mesesFalta, mesesFaltaRef, quotaMensal,
      });
    }
  }
  resultado.sort((a, b) => b.totalEmFalta - a.totalEmFalta);
  return resultado;
}

/**
 * Quotas em atraso do ano corrente · só meses já passados (incluindo o atual após dia 8).
 */
export async function quotasAtrasoAnoCorrente(ano = new Date().getFullYear()) {
  const tenants = await store.listDocs('tenants');
  return atrasoDoAno(String(ano), tenants, new Date());
}

/**
 * v2.15 · Quotas em atraso de TODOS os anos com ledger até ao ano corrente,
 * somadas por condómino. Usar sempre que a pergunta é "este condómino deve
 * alguma coisa?" (Declaração de Não Dívida, Avisos de Atraso).
 * Inclui também as dívidas antigas explícitas (meta.config.dividasAnoAnterior).
 *
 * @returns [{ tenantId, tenantName, fraction, totalEmFalta, mesesFalta (ano corrente),
 *             mesesFaltaRef (todos, 'YYYY-MM'), porAno: { '2026': cent, ... } }]
 */
export async function quotasAtrasoTotal(anoCorrente = new Date().getFullYear()) {
  const atual = await quotasAtrasoAnoCorrente(anoCorrente);
  const anteriores = await dividasArrastadas(anoCorrente);
  const porTenant = new Map();
  for (const a of atual) {
    porTenant.set(a.tenantId, {
      ...a, mesesFaltaRef: [...(a.mesesFaltaRef || [])],
      porAno: { [String(anoCorrente)]: a.totalEmFalta },
    });
  }
  for (const d of anteriores) {
    const k = d.tenantId;
    if (!porTenant.has(k)) {
      porTenant.set(k, {
        tenantId: k, tenantName: d.tenantName, fraction: d.fraction,
        totalEmFalta: 0, mesesFalta: [], mesesFaltaRef: [], porAno: {},
      });
    }
    const e = porTenant.get(k);
    e.totalEmFalta += d.valor_centimos || 0;
    if (d.mesesFaltaRef) e.mesesFaltaRef.unshift(...d.mesesFaltaRef);
    const chave = d.ano || 'anterior';
    e.porAno[chave] = (e.porAno[chave] || 0) + (d.valor_centimos || 0);
  }
  return [...porTenant.values()].sort((a, b) => b.totalEmFalta - a.totalEmFalta);
}

/**
 * Prestações em atraso de planos ativos.
 * Considera prestações com estado != 'paga' e valor > 0.
 */
export async function prestacoesAtraso() {
  const planos = await store.listDocs('planos');
  const prestacoes = await store.listDocs('prestacoes');
  const tenants = await store.listDocs('tenants');
  const tenantMap = {};
  tenants.forEach(t => { tenantMap[t.id] = t; });

  const resultado = [];
  for (const plano of planos) {
    if (plano.estado !== 'ativo') continue;
    const prestPlano = prestacoes.filter(p => p.planoId === plano.id);

    // Agrupar por tenant
    const porTenant = {};
    prestPlano.forEach(p => {
      if (!porTenant[p.tenantId]) porTenant[p.tenantId] = { pendentes: [], totalPendente: 0, jaPago: 0 };
      const falta = (p.valor_centimos || 0) - (p.valorPago_centimos || 0);
      if (p.estado !== 'paga' && p.estado !== 'cancelada' && !p.acordoId && falta > 0) {
        porTenant[p.tenantId].pendentes.push(p);
        porTenant[p.tenantId].totalPendente += falta;
        porTenant[p.tenantId].jaPago += (p.valorPago_centimos || 0);
      }
    });

    for (const [tid, info] of Object.entries(porTenant)) {
      if (info.totalPendente <= 0) continue;
      const t = tenantMap[tid];
      resultado.push({
        planoId: plano.id,
        planoNome: plano.nome,
        tenantId: tid,
        tenantName: t?.name || '?',
        fraction: t?.fraction || '',
        totalPendente: info.totalPendente,
        jaPago: info.jaPago,
        nPrestacoes: info.pendentes.length,
      });
    }
  }

  resultado.sort((a, b) => b.totalPendente - a.totalPendente);
  return resultado;
}

