/**
 * v2.28.31 · Contas em aberto por condómino + aplicação de pagamentos a dívidas.
 *
 * Um recibo pode agora pagar, de uma vez:
 *   - quotas (meses, como antes), e
 *   - "componentes": amortizações de planos de pagamento (incl. acordos) e de
 *     dívidas antigas registadas (meta.config.dividasAnoAnterior).
 *
 * Acordos de pagamento (planos com `tipo: 'acordo'`, ver acordos.js) juntam
 * dívidas de um condómino; cada valor pago ao acordo é repartido
 * PROPORCIONALMENTE pelas dívidas que o acordo inclui (decisão da administração, 14/12/2026).
 *
 * Todas as aplicações devolvem uma "alocação" que fica no recibo, para o
 * cancelamento reverter exatamente o que foi feito.
 */

import * as store from '../store/local-store.js';
import * as emAberto from './em-aberto.js';
import * as prestacoes from './prestacoes.js';
import * as quotasLedger from './quotas-ledger.js';
import { currentMonthRef } from '../utils/format.js';

// Compatível com a v2.27 (produção), que ainda não tem quotaDoMes nem alocação por mês no registo.
export const quotaDoMes = (tenant, mref) => (typeof quotasLedger.quotaDoMes === 'function'
  ? quotasLedger.quotaDoMes(tenant, mref)
  : (tenant?.rentByYear?.[String(mref).slice(0, 4)] || 0));

/** Abate `valor` a meses de quotas no registo (mais antigos primeiro, até à quota de cada mês). Devolve { mref: cêntimos }. */
async function ledgerAplicar(tenantId, meses, valor) {
  const tenant = await store.getDoc('tenants', tenantId);
  const alloc = {};
  let rest = valor;
  const porAno = {};
  for (const m of [...new Set(meses || [])].sort()) (porAno[m.slice(0, 4)] = porAno[m.slice(0, 4)] || []).push(m);
  for (const [ano, lista] of Object.entries(porAno)) {
    if (rest <= 0) break;
    const ledger = (await quotasLedger.getLedger(ano)) || { id: quotasLedger.ledgerIdDoAno(ano), ano, pagamentos: {}, criadoEm: new Date().toISOString(), origem: 'criado por acordo de pagamento' };
    if (!ledger.pagamentos) ledger.pagamentos = {};
    const pt = ledger.pagamentos[tenantId] = ledger.pagamentos[tenantId] || {};
    for (const m of lista) {
      if (rest <= 0) break;
      const falta = Math.max(0, (quotaDoMes(tenant, m) || 0) - (pt[m] || 0));
      const a = Math.min(rest, falta);
      if (a <= 0) continue;
      pt[m] = (pt[m] || 0) + a; alloc[m] = a; rest -= a;
    }
    ledger.atualizadoEm = new Date().toISOString();
    await store.setDoc('meta', ledger);
  }
  return alloc;
}

async function ledgerReverter(tenantId, alloc) {
  const porAno = {};
  for (const [m, v] of Object.entries(alloc || {})) (porAno[m.slice(0, 4)] = porAno[m.slice(0, 4)] || {})[m] = v;
  for (const [ano, al] of Object.entries(porAno)) {
    const ledger = await quotasLedger.getLedger(ano);
    const pt = ledger?.pagamentos?.[tenantId];
    if (!pt) continue;
    for (const [m, v] of Object.entries(al)) {
      const novo = (pt[m] || 0) - v;
      if (novo > 0) pt[m] = novo; else delete pt[m];
    }
    ledger.atualizadoEm = new Date().toISOString();
    await store.setDoc('meta', ledger);
  }
}

const MES_ABREV = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const mesCurto = (mref) => { const [y, m] = mref.split('-'); return `${MES_ABREV[Number(m) - 1]} ${y}`; };

// ───────────────────────── leitura ─────────────────────────

/**
 * Tudo o que um condómino tem em aberto.
 * @returns {Promise<{ quotas: Array, dividas: Array, planos: Array, totalEmFalta: number, totalAtraso: number }>}
 *  quotas:  [{ mref, emFalta }]  (meses em atraso de anos com registo, incl. o ano corrente)
 *  dividas: [{ id, tipo:'divida', anoChave, descricao, emFalta }]  (dívidas antigas registadas, fora de acordos)
 *  planos:  [{ id, tipo:'plano', planoId, acordo, descricao, emFalta, vencido, proxima }]
 */
export async function itensEmAberto(tenantId, anoCorrente = new Date().getFullYear()) {
  const mesAtual = currentMonthRef();
  const quotas = [];
  const dividas = [];

  const total = (await emAberto.quotasAtrasoTotal(anoCorrente)).find(x => x.tenantId === tenantId);
  if (total) {
    const tenant = await store.getDoc('tenants', tenantId);
    for (const mref of [...new Set(total.mesesFaltaRef || [])].sort()) {
      const q = quotaDoMes(tenant, mref) || 0;
      const pago = (await quotasLedger.valorPagoNoMes(tenantId, mref)) || 0;
      if (q - pago > 0) quotas.push({ mref, emFalta: q - pago });
    }
  }
  for (const d of await emAberto.dividasArrastadas(anoCorrente)) {
    if (d.tenantId !== tenantId || d.calculada) continue;
    dividas.push({ id: `divida:${d.anoChave}`, tipo: 'divida', anoChave: d.anoChave, descricao: d.origem + (d.detalhe ? ` (${d.detalhe})` : ''), emFalta: d.valor_centimos || 0 });
  }

  const planos = [];
  const todosPlanos = (await store.listDocs('planos')).filter(p => p.estado === 'ativo');
  const prest = (await store.listDocs('prestacoes')).filter(p => p.tenantId === tenantId && p.estado !== 'paga' && p.estado !== 'cancelada' && !p.acordoId);
  for (const pl of todosPlanos) {
    const minhas = prest.filter(p => p.planoId === pl.id).sort((a, b) => (a.mesReferencia || '').localeCompare(b.mesReferencia || ''));
    const emFalta = minhas.reduce((s, p) => s + prestacoes.emFalta(p), 0);
    if (emFalta <= 0) continue;
    const vencido = minhas.filter(p => (p.mesReferencia || '') <= mesAtual).reduce((s, p) => s + prestacoes.emFalta(p), 0);
    const prox = minhas.find(p => (p.mesReferencia || '') >= mesAtual);
    planos.push({
      id: `plano:${pl.id}`, tipo: 'plano', planoId: pl.id, acordo: pl.tipo === 'acordo',
      descricao: pl.nome, emFalta, vencido,
      proxima: prox ? { mref: prox.mesReferencia, valor: prestacoes.emFalta(prox) } : null,
      porMes: Object.fromEntries(minhas.map(p => [p.mesReferencia, prestacoes.emFalta(p)])),
    });
  }
  const totalEmFalta = quotas.reduce((s, q) => s + q.emFalta, 0) + dividas.reduce((s, d) => s + d.emFalta, 0) + planos.reduce((s, p) => s + p.emFalta, 0);
  const totalAtraso = quotas.reduce((s, q) => s + q.emFalta, 0) + dividas.reduce((s, d) => s + d.emFalta, 0) + planos.reduce((s, p) => s + p.vencido, 0);
  return { quotas, dividas, planos, totalEmFalta, totalAtraso, mesCurto };
}

// ───────────────────────── aplicar / reverter ─────────────────────────

/** Quanto ainda está em dívida num componente (plano/acordo ou dívida antiga). */
export async function emDividaComponente(c, tenantId) {
  if (c.tipo === 'divida') {
    const config = await store.getDoc('meta', 'config');
    return config?.dividasAnoAnterior?.[c.anoChave]?.[tenantId]?.valor_centimos || 0;
  }
  if (c.tipo === 'plano') {
    return (await store.listDocs('prestacoes'))
      .filter(p => p.planoId === c.planoId && p.tenantId === tenantId && p.estado !== 'paga' && p.estado !== 'cancelada' && !p.acordoId)
      .reduce((s, p) => s + prestacoes.emFalta(p), 0);
  }
  return 0;
}

/** Abate `valor` a uma dívida antiga registada. Devolve { aplicado }. */
export async function aplicarDivida(anoChave, tenantId, valor, reciboId) {
  const config = await store.getDoc('meta', 'config');
  const d = config?.dividasAnoAnterior?.[anoChave]?.[tenantId];
  if (!d) return { aplicado: 0 };
  const aplicado = Math.max(0, Math.min(valor, d.valor_centimos || 0));
  if (!aplicado) return { aplicado: 0 };
  d.valorOriginal_centimos = d.valorOriginal_centimos ?? d.valor_centimos;
  d.valor_centimos -= aplicado;
  d.amortizacoes = [...(d.amortizacoes || []), { reciboId, valor_centimos: aplicado, em: Date.now() }];
  d.liquidada = d.valor_centimos <= 0;
  await store.setDoc('meta', config);
  return { aplicado };
}

async function reverterDivida(anoChave, tenantId, valor, reciboId) {
  const config = await store.getDoc('meta', 'config');
  const d = config?.dividasAnoAnterior?.[anoChave]?.[tenantId];
  if (!d) return;
  d.valor_centimos = (d.valor_centimos || 0) + valor;
  d.amortizacoes = (d.amortizacoes || []).filter(a => a.reciboId !== reciboId);
  d.liquidada = false;
  await store.setDoc('meta', config);
}

/**
 * Aplica `valor` às prestações em aberto de um plano (mais antigas primeiro).
 * Se o plano for um acordo, o valor aplicado é depois repartido pelas dívidas do acordo.
 * @param {string[]} [prestIds] limitar a estas prestações (fluxo antigo "Prestação de plano")
 */
export async function aplicarPlano(planoId, tenantId, valor, reciboId, prestIds = null) {
  let lista = (await store.listDocs('prestacoes'))
    .filter(p => p.planoId === planoId && p.tenantId === tenantId && p.estado !== 'paga' && p.estado !== 'cancelada' && !p.acordoId);
  if (prestIds) lista = prestIds.map(id => lista.find(p => p.id === id)).filter(Boolean);
  else lista.sort((a, b) => (a.mesReferencia || '').localeCompare(b.mesReferencia || ''));
  let restante = valor;
  const prestAlloc = [];
  for (const p of lista) {
    if (restante <= 0) break;
    const r = await prestacoes.aplicarPagamento(p.id, restante, reciboId);
    if (r.aplicado > 0) { prestAlloc.push({ prestId: p.id, valor: r.aplicado }); restante -= r.aplicado; }
  }
  const aplicado = valor - restante;
  let acordoAlloc = null;
  const plano = await store.getDoc('planos', planoId);
  if (plano?.tipo === 'acordo' && aplicado > 0) acordoAlloc = await amortizarAcordo(plano, aplicado, reciboId);
  return { aplicado, prestAlloc, acordoAlloc };
}

/** Repartição proporcional de `valor` pelas dívidas de um acordo (limitada ao que falta em cada uma). */
export function repartirProporcional(itens, valor) {
  const faltas = itens.map(it => Math.max(0, (it.valor_centimos || 0) - (it.amortizado_centimos || 0)));
  const pesos = itens.map(it => it.valor_centimos || 0);
  const out = itens.map(() => 0);
  let restante = Math.min(valor, faltas.reduce((s, f) => s + f, 0));
  // até 5 passagens: o que não cabe num item (já liquidado) passa para os outros
  for (let passo = 0; passo < 5 && restante > 0; passo++) {
    const ativos = faltas.map((f, i) => f - out[i] > 0 ? i : -1).filter(i => i >= 0);
    const somaPesos = ativos.reduce((s, i) => s + pesos[i], 0);
    const peso = (i) => (somaPesos > 0 ? pesos[i] : 1);
    const total = somaPesos > 0 ? somaPesos : ativos.length;
    let distribuido = 0;
    ativos.forEach((i, k) => {
      const quota = k === ativos.length - 1 ? restante - distribuido : Math.floor(restante * peso(i) / total);
      const v = Math.min(quota, faltas[i] - out[i]);
      out[i] += v; distribuido += v;
    });
    restante -= distribuido;
    if (distribuido === 0) break;
  }
  return out;
}

async function amortizarAcordo(plano, valor, reciboId) {
  const itens = plano.itens || [];
  const partes = repartirProporcional(itens, valor);
  const alloc = [];
  for (let i = 0; i < itens.length; i++) {
    const v = partes[i];
    if (!v) continue;
    const it = itens[i];
    const reg = { idx: i, valor: v };
    if (it.tipo === 'plano') {
      // prestações do plano original que ficaram dentro do acordo
      let r = v;
      reg.prestAlloc = [];
      for (const pid of it.prestacoesIds || []) {
        if (r <= 0) break;
        const p = await store.getDoc('prestacoes', pid);
        if (!p) continue;
        const falta = prestacoes.emFalta(p);
        const a = Math.min(r, falta);
        if (a <= 0) continue;
        p.valorPago_centimos = (p.valorPago_centimos || 0) + a;
        if (p.valorPago_centimos >= (p.valor_centimos || 0)) { p.estado = 'paga'; p.pagoEm = Date.now(); }
        p.reciboId = reciboId;
        await store.setDoc('prestacoes', p);
        reg.prestAlloc.push({ prestId: pid, valor: a }); r -= a;
      }
    } else if (it.tipo === 'divida') {
      await aplicarDivida(it.anoChave, plano.tenantId, v, reciboId);
    } else if (it.tipo === 'quotas') {
      reg.ledgerAlloc = await ledgerAplicar(plano.tenantId, it.meses || [], v);
    }
    it.amortizado_centimos = (it.amortizado_centimos || 0) + v;
    alloc.push(reg);
  }
  plano.itens = itens;
  await store.setDoc('planos', plano);
  return alloc;
}

async function reverterAcordo(planoId, acordoAlloc, reciboId) {
  const plano = await store.getDoc('planos', planoId);
  if (!plano) return;
  for (const reg of acordoAlloc || []) {
    const it = plano.itens?.[reg.idx];
    if (!it) continue;
    if (it.tipo === 'plano') {
      for (const a of reg.prestAlloc || []) {
        const p = await store.getDoc('prestacoes', a.prestId);
        if (!p) continue;
        p.valorPago_centimos = Math.max(0, (p.valorPago_centimos || 0) - a.valor);
        if (p.estado === 'paga' && p.valorPago_centimos < (p.valor_centimos || 0)) { p.estado = (p.mesReferencia || '') < currentMonthRef() ? 'em_atraso' : 'pendente'; p.pagoEm = null; }
        await store.setDoc('prestacoes', p);
      }
    } else if (it.tipo === 'divida') {
      await reverterDivida(it.anoChave, plano.tenantId, reg.valor, reciboId);
    } else if (it.tipo === 'quotas' && reg.ledgerAlloc) {
      await ledgerReverter(plano.tenantId, reg.ledgerAlloc);
    }
    it.amortizado_centimos = Math.max(0, (it.amortizado_centimos || 0) - reg.valor);
  }
  await store.setDoc('planos', plano);
}

/**
 * Aplica os componentes de um recibo. Devolve os componentes com a alocação
 * e o valor que não coube em nenhuma dívida (vai para saldo a favor).
 */
export async function aplicarComponentes(componentes, tenantId, reciboId) {
  const out = [];
  let sobra = 0;
  for (const c of componentes || []) {
    const v = c.valor_centimos || 0;
    if (v <= 0) continue;
    let r = { aplicado: 0 };
    if (c.tipo === 'plano') r = await aplicarPlano(c.planoId, tenantId, v, reciboId);
    else if (c.tipo === 'divida') r = await aplicarDivida(c.anoChave, tenantId, v, reciboId);
    sobra += v - (r.aplicado || 0);
    out.push({ ...c, aplicado_centimos: r.aplicado || 0, prestAlloc: r.prestAlloc || null, acordoAlloc: r.acordoAlloc || null });
  }
  return { componentes: out, sobra };
}

/** Reverte tudo o que `aplicarComponentes` (ou um pagamento de acordo) fez. */
export async function reverterComponentes(recibo) {
  for (const c of recibo.componentes || []) {
    if (c.tipo === 'plano') {
      for (const a of c.prestAlloc || []) { try { await prestacoes.reverterPagamento(a.prestId, a.valor); } catch (e) { console.warn(e); } }
      if (c.acordoAlloc) await reverterAcordo(c.planoId, c.acordoAlloc, recibo.id);
    } else if (c.tipo === 'divida' && c.aplicado_centimos) {
      await reverterDivida(c.anoChave, recibo.tenantId, c.aplicado_centimos, recibo.id);
    }
  }
  if (recibo.acordoAlloc && recibo.planoId) await reverterAcordo(recibo.planoId, recibo.acordoAlloc, recibo.id);
}

export { mesCurto };

/**
 * v2.28.34 · Resumo para o Início: valores em aberto de TODOS os condóminos, numa só passagem.
 * @returns {Promise<Array<{ tenantId, fraction, tenantName, quotas, dividas, planos, acordo, total, totalAtraso }>>}
 *   quotas/dividas/planos/acordo = cêntimos em atraso (planos e acordo: só prestações vencidas);
 *   acordo também traz { emFalta } quando existe.
 */
export async function resumoPorCondomino(anoCorrente = new Date().getFullYear()) {
  const mesAtual = currentMonthRef();
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm);
  const out = new Map(tenants.map(t => [t.id, { tenantId: t.id, fraction: t.fraction, tenantName: t.name, quotas: 0, dividas: 0, planos: 0, acordo: 0, acordoEmFalta: 0, temAcordo: false }]));
  for (const a of await emAberto.quotasAtrasoAnoCorrente(anoCorrente)) { const e = out.get(a.tenantId); if (e) e.quotas += a.totalEmFalta || 0; }
  for (const d of await emAberto.dividasArrastadas(anoCorrente)) {
    const e = out.get(d.tenantId); if (!e) continue;
    if (d.calculada) e.quotas += d.valor_centimos || 0; else e.dividas += d.valor_centimos || 0;
  }
  const planos = new Map((await store.listDocs('planos')).filter(p => p.estado === 'ativo').map(p => [p.id, p]));
  for (const p of await store.listDocs('prestacoes')) {
    const pl = planos.get(p.planoId);
    const e = out.get(p.tenantId);
    if (!pl || !e || p.estado === 'paga' || p.estado === 'cancelada' || p.acordoId) continue;
    const falta = prestacoes.emFalta(p);
    if (falta <= 0) continue;
    const vencida = (p.mesReferencia || '') < mesAtual;
    if (pl.tipo === 'acordo') { e.temAcordo = true; e.acordoEmFalta += falta; if (vencida) e.acordo += falta; }
    else if (vencida) e.planos += falta;
  }
  return [...out.values()].map(e => ({ ...e, totalAtraso: e.quotas + e.dividas + e.planos + e.acordo }))
    .sort((a, b) => b.totalAtraso - a.totalAtraso || String(a.fraction).localeCompare(String(b.fraction), 'pt'));
}

/**
 * v03.01 · Publica, na cópia de cada condómino, os seus valores em aberto com descrição
 * (a mesma conta do Início do admin), para o portal mostrar o mesmo total e o detalhe.
 * Chamado ao publicar o resumo do portal (Início do admin, depois de registar pagamentos).
 */
export async function publicarEmAbertoPortal(anoCorrente = new Date().getFullYear()) {
  const ano = String(anoCorrente);
  const mesAtual = currentMonthRef();
  const tenants = (await store.listDocs('tenants')).filter(t => !t.inativoEm);
  const itens = new Map(tenants.map(t => [t.id, []]));
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  for (const a of await emAberto.quotasAtrasoAnoCorrente(Number(ano))) {
    if (!(a.totalEmFalta > 0)) continue;
    itens.get(a.tenantId)?.push({ tipo: 'quotas', descricao: `Quotas de ${ano} em atraso`, detalhe: (a.mesesFalta || []).map(m => MES[m - 1]).join(', '), valor_centimos: a.totalEmFalta });
  }
  for (const d of await emAberto.dividasArrastadas(Number(ano))) {
    itens.get(d.tenantId)?.push({ tipo: d.calculada ? 'quotas' : 'divida', descricao: d.origem || 'Dívida de anos anteriores', detalhe: d.detalhe || '', valor_centimos: d.valor_centimos || 0 });
  }
  const planos = new Map((await store.listDocs('planos')).filter(p => p.estado === 'ativo').map(p => [p.id, p]));
  const porPlano = new Map();
  for (const p of await store.listDocs('prestacoes')) {
    const pl = planos.get(p.planoId);
    if (!pl || !itens.has(p.tenantId) || p.estado === 'paga' || p.estado === 'cancelada' || p.acordoId) continue;
    if ((p.mesReferencia || '') >= mesAtual) continue;   // só prestações já vencidas
    const falta = prestacoes.emFalta(p);
    if (falta <= 0) continue;
    const k = p.tenantId + '|' + pl.id;
    const e = porPlano.get(k) || { tenantId: p.tenantId, tipo: pl.tipo === 'acordo' ? 'acordo' : 'plano', descricao: pl.tipo === 'acordo' ? 'Acordo de pagamento · prestações em atraso' : `${pl.nome || pl.descricao || 'Plano'} · prestações em atraso`, valor_centimos: 0, n: 0 };
    e.valor_centimos += falta; e.n++;
    porPlano.set(k, e);
  }
  for (const e of porPlano.values()) itens.get(e.tenantId).push({ tipo: e.tipo, descricao: e.descricao, detalhe: e.n === 1 ? '1 prestação' : `${e.n} prestações`, valor_centimos: e.valor_centimos });
  let gravados = 0;
  for (const [tid, lista] of itens) {
    const total = lista.reduce((s, i) => s + i.valor_centimos, 0);
    if (await store.gravarEmAbertoCondomino(ano, tid, { total_centimos: total, itens: lista })) gravados++;
  }
  return gravados;
}
