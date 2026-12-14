/**
 * v2.28.31 · Acordos de pagamento.
 *
 * Um acordo junta as dívidas de UM condómino (quotas de anos anteriores, dívidas
 * antigas registadas, prestações de planos em aberto) e divide o total em N
 * prestações mensais. É guardado como um plano (`planos`, `tipo: 'acordo'`), por
 * isso as prestações aparecem em Em aberto, nos avisos e no registo de pagamento.
 *
 * As dívidas incluídas ficam marcadas (acordoId) e deixam de aparecer à parte.
 * Cada pagamento ao acordo é repartido proporcionalmente por elas
 * (contas-abertas.amortizarAcordo).
 */

import * as store from '../store/local-store.js';
import * as emAberto from './em-aberto.js';
import * as prestacoes from './prestacoes.js';
import { currentMonthRef, compararFracao } from '../utils/format.js';

function addMonths(yyyyMm, n) {
  const [y, m] = yyyyMm.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/**
 * Dívidas que podem entrar num acordo, por condómino.
 * Só entram no seletor os condóminos com valores em atraso de ANOS ANTERIORES
 * (quotas calculadas de anos com registo, ou dívidas antigas registadas).
 * @returns {Promise<Array<{ tenantId, tenantName, fraction, itens: Array, totalAnterior }>>}
 */
export async function candidatos(anoCorrente = new Date().getFullYear()) {
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm);
  const porT = new Map(tenants.map(t => [t.id, { tenantId: t.id, tenantName: t.name, fraction: t.fraction, itens: [], totalAnterior: 0 }]));
  const ano = String(anoCorrente);

  for (const d of await emAberto.dividasArrastadas(anoCorrente)) {
    const e = porT.get(d.tenantId);
    if (!e || !(d.valor_centimos > 0)) continue;
    if (d.calculada) {
      e.itens.push({ tipo: 'quotas', id: `quotas:${d.ano}`, descricao: `Quotas de ${d.ano} em falta (${d.detalhe})`, meses: d.mesesFaltaRef || [], valor_centimos: d.valor_centimos, anterior: true });
    } else {
      e.itens.push({ tipo: 'divida', id: `divida:${d.anoChave}`, anoChave: d.anoChave, descricao: d.origem + (d.detalhe ? ` (${d.detalhe})` : ''), valor_centimos: d.valor_centimos, anterior: true });
    }
    e.totalAnterior += d.valor_centimos;
  }

  // prestações em aberto de planos normais (não acordos), por plano
  const planos = (await store.listDocs('planos')).filter(p => p.estado === 'ativo' && p.tipo !== 'acordo');
  const prest = (await store.listDocs('prestacoes')).filter(p => p.estado !== 'paga' && p.estado !== 'cancelada' && !p.acordoId);
  const mesAtual = currentMonthRef();
  for (const pl of planos) {
    for (const e of porT.values()) {
      const minhas = prest.filter(p => p.planoId === pl.id && p.tenantId === e.tenantId);
      const falta = minhas.reduce((s, p) => s + prestacoes.emFalta(p), 0);
      if (falta <= 0) continue;
      const vencidas = minhas.filter(p => (p.mesReferencia || '') < mesAtual).length;
      e.itens.push({
        tipo: 'plano', id: `plano:${pl.id}`, planoId: pl.id, prestacoesIds: minhas.map(p => p.id),
        descricao: `${pl.nome} (${minhas.length} prestaç${minhas.length === 1 ? 'ão' : 'ões'} em aberto${vencidas ? `, ${vencidas} vencida${vencidas === 1 ? '' : 's'}` : ''})`,
        valor_centimos: falta, anterior: (pl.ano || '') < ano,
      });
      if ((pl.ano || '') < ano) e.totalAnterior += falta;
    }
  }
  return [...porT.values()].filter(e => e.totalAnterior > 0)
    .sort((a, b) => compararFracao(a.fraction, b.fraction));
}

/** Prestações do acordo: valor base e a última com o resto. */
export function calcularPrestacoes(total, n, inicio) {
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => ({
    mref: addMonths(inicio, i),
    valor_centimos: i === n - 1 ? total - base * (n - 1) : base,
  }));
}

/**
 * Cria o acordo.
 * @param {{ tenantId, itens: Array (de candidatos(), com valor_centimos), numeroPrestacoes, inicio: 'YYYY-MM', nota? }} d
 */
export async function criar(d, operatorName) {
  const tenant = await store.getDoc('tenants', d.tenantId);
  if (!tenant) throw new Error('Condómino não encontrado.');
  const itens = (d.itens || []).filter(i => i.valor_centimos > 0);
  if (!itens.length) throw new Error('Escolha pelo menos uma dívida.');
  const n = parseInt(d.numeroPrestacoes, 10);
  if (!(n >= 1 && n <= 60)) throw new Error('O número de meses deve estar entre 1 e 60.');
  if (!/^\d{4}-\d{2}$/.test(d.inicio || '')) throw new Error('Mês de início inválido.');
  const total = itens.reduce((s, i) => s + i.valor_centimos, 0);
  const parcelas = calcularPrestacoes(total, n, d.inicio);

  const plano = await store.setDoc('planos', {
    tipo: 'acordo',
    nome: `Acordo de pagamento · ${tenant.fraction}`,
    descricao: d.nota?.trim() || itens.map(i => i.descricao).join(' + '),
    ano: d.inicio.slice(0, 4),
    tenantId: tenant.id,
    valorTotal_centimos: total,
    numeroPrestacoes: n,
    baseCalculo: 'manual',
    dataInicio: d.inicio,
    dataPrevisaoFim: parcelas[n - 1].mref,
    distribuicao: { [tenant.id]: { totalDevido_centimos: total, permilage: tenant.permilage || 0, tenantName: tenant.name, fraction: tenant.fraction } },
    itens: itens.map(i => ({
      tipo: i.tipo, descricao: i.descricao, valor_centimos: i.valor_centimos, amortizado_centimos: 0,
      planoId: i.planoId || null, prestacoesIds: i.prestacoesIds || null, anoChave: i.anoChave || null, meses: i.meses || null,
    })),
    estado: 'ativo',
    criadoEm: Date.now(),
    criadoPor: operatorName || null,
  });

  // marcar as dívidas incluídas
  for (const it of itens) {
    if (it.tipo === 'plano') {
      for (const pid of it.prestacoesIds || []) {
        const p = await store.getDoc('prestacoes', pid);
        if (p) { p.acordoId = plano.id; await store.setDoc('prestacoes', p); }
      }
    } else if (it.tipo === 'divida') {
      const config = await store.getDoc('meta', 'config');
      const dv = config?.dividasAnoAnterior?.[it.anoChave]?.[tenant.id];
      if (dv) { dv.acordoId = plano.id; await store.setDoc('meta', config); }
    }
    // 'quotas' (meses de anos com registo): ficam excluídos pelos itens do acordo (em-aberto.mesesEmAcordo)
  }

  for (let i = 0; i < n; i++) {
    await store.setDoc('prestacoes', {
      planoId: plano.id, planoNome: plano.nome, tipoPlano: 'acordo',
      tenantId: tenant.id, tenantName: tenant.name, fraction: tenant.fraction,
      numeroPrestacao: i + 1, totalPrestacoes: n,
      valor_centimos: parcelas[i].valor_centimos,
      mesReferencia: parcelas[i].mref, dataPrevista: `${parcelas[i].mref}-15`,
      estado: parcelas[i].mref < currentMonthRef() ? 'em_atraso' : 'pendente',
      reciboId: null, pagoEm: null, createdAt: Date.now(),
    });
  }
  return plano;
}

/**
 * Cancela o acordo: as prestações por pagar são canceladas e as dívidas
 * voltam a aparecer à parte, com o que ainda falta.
 */
export async function cancelar(planoId, motivo, operatorName) {
  const plano = await store.getDoc('planos', planoId);
  if (!plano || plano.tipo !== 'acordo') throw new Error('Acordo não encontrado.');
  for (const p of await store.listDocs('prestacoes')) {
    if (p.planoId === planoId && p.estado !== 'paga') {
      p.estado = 'cancelada'; await store.setDoc('prestacoes', p);
    }
    if (p.acordoId === planoId) { delete p.acordoId; await store.setDoc('prestacoes', p); }
  }
  const config = await store.getDoc('meta', 'config');
  let mudou = false;
  for (const porT of Object.values(config?.dividasAnoAnterior || {})) {
    const dv = porT?.[plano.tenantId];
    if (dv?.acordoId === planoId) { delete dv.acordoId; mudou = true; }
  }
  if (mudou) await store.setDoc('meta', config);
  plano.estado = 'cancelado';
  plano.canceladoEm = Date.now();
  plano.canceladoPor = operatorName || null;
  plano.motivoCancelamento = motivo || '';
  await store.setDoc('planos', plano);
  return plano;
}

/** Acordo ativo de um condómino (ou null). */
export async function ativoDe(tenantId) {
  return (await store.listDocs('planos')).find(p => p.tipo === 'acordo' && p.estado === 'ativo' && p.tenantId === tenantId) || null;
}

/** Prestação do acordo num mês (para "quota + acordo"). */
export async function prestacaoDoMes(tenantId, mref) {
  const a = await ativoDe(tenantId);
  if (!a) return null;
  return (await store.listDocs('prestacoes')).find(p => p.planoId === a.id && p.mesReferencia === mref && p.estado !== 'cancelada') || null;
}
