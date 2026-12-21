/**
 * Página: Menu Principal · Admin
 */

import * as auth from '../../auth/local-auth.js';
import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import * as saldoBanco from '../../modules/saldo-banco.js';
import * as analise from '../../modules/analise.js';
import * as comunicacoes from '../../modules/comunicacoes.js';
import * as modalRP from '../modal-registar-pagamento.js';
import * as modalND from '../modal-nova-despesa.js';
import { icon } from '../icons.js';
import { formatMoney, formatDate } from '../../utils/format.js';
import * as orcamento from '../../modules/orcamento.js';
import * as quotasLedger from '../../modules/quotas-ledger.js';
import * as dg from '../dash-graficos.js';
import { GRUPOS_ADMIN } from '../drawer.js';
import * as manut from '../../modules/manutencoes.js';
import * as emAberto from '../../modules/em-aberto.js';
import * as contasAbertas from '../../modules/contas-abertas.js';
import * as seguros from '../../modules/seguros.js';
import * as migracoes from '../../modules/migracoes.js';
import * as resumoPublico from '../../modules/resumo-publico.js';
import { escHtml } from '../../utils/html.js';
import * as motion from '../motion.js';
import * as gaugeOrc from '../gauge-orc.js';

export async function render(container) {
  const session = auth.getSession();
  const operatorName = session?.operatorName || 'Operador';
  const naoLidas = await comunicacoes.contagemNaoLidasAdmin();

  container.innerHTML = `
    <div class="app">
      <header class="header">
        <div class="brand" id="brand">
          <div class="brand-mark">${icon('logo-mark', 'brand-mark-svg')}</div>
          <div class="brand-text">
            <div class="name">Gestão do Condomínio AR24</div>
            <div class="sub">Av. Amália Rodrigues · 24</div>
          </div>
        </div>
        <div class="header-actions">
          <button class="btn-hamburger" id="hamburger" title="Menu">
            <span class="hl"></span><span class="hl"></span><span class="hl"></span>
          </button>
        </div>
      </header>

      <main class="main main-dash">
        <section class="ck-hero">
          <div class="ck-hello">Olá, ${operatorName}</div>
          <div class="ck-date">${dataHoje()} · Exercício ${new Date().getFullYear()}</div>
        </section>
        <!-- v2.28.13 · painel novo (aprovado no canvas): números coerentes, atenção à direita no PC -->
        <div class="dh" id="home-kpis" aria-busy="true">${motion.esqueletoAdmin()}</div>
      </main>
    </div>
  `;

  // v2.21 · correções de dados pontuais (correm uma única vez)
  try {
    const feitas = await migracoes.correrPendentes(operatorName);
    for (const f of feitas) avisarMigracao(f);
  } catch (e) { console.warn('[home] migrações:', e); }
  // v2.28.38 · privacidade: dados privados fora de meta/config e cópias do ledger por condómino
  try {
    const { sincronizarPrivacidade } = await import('../../store/local-store.js');
    const r = await sincronizarPrivacidade();
    if (r.movidas || r.espelhos) console.log('[privacidade]', r);
  } catch (e) { console.warn('[home] privacidade:', e); }

  await refreshSaldo(container, naoLidas);
  // v2.26/27 · atualizar o resumo agregado que o portal dos condóminos mostra, com estado visível
  const portalEl = container.querySelector('#ck-portal');
  resumoPublico.publicarAtual()
    .then(() => {
      const st = resumoPublico.estadoUltimaPublicacao;
      if (portalEl) portalEl.innerHTML = `✓ Portal dos condóminos atualizado às ${new Date().toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}` +
        (st?.erros?.length ? ` <span style="color:#B45309">(aviso: ${st.erros.join(' · ')})</span>` : '');
    })
    .catch(e => {
      console.warn('[home] resumo público:', e);
      if (portalEl) portalEl.innerHTML = `<span style="color:#B91C1C">⚠ O portal dos condóminos não foi atualizado: ${escapeHtml(e.message || String(e))}</span>`;
    });

  container.querySelector('#hamburger').addEventListener('click', () => {
    if (confirm('Terminar sessão?')) {
      auth.logout();
      router.navigate('login');
    }
  });

  container.querySelector('#brand').addEventListener('click', () => {
    router.navigate('admin/home');
  });
}

/** v2.22 · aviso de uma correção de dados (aplicada ou por concluir). */
export function avisarMigracao(f) {
  const eur = ((f.total_centimos || 0) / 100).toLocaleString('pt-PT', { minimumFractionDigits: 2 });
  if (f.concluida) {
    alert(`Correção aplicada: ${f.n} despesa(s) · ${eur} € passaram de "${f.origem}" para "${f.destino}".\nA Análise e o Orçamento já as contam na rúbrica orçamentada.`);
  } else {
    alert(`Não consegui concluir a correção das rúbricas: ${f.motivo || 'motivo desconhecido'}\n` +
      `Diagnóstico: ${JSON.stringify(f.diagnostico || {})}\nEnvia esta mensagem ao Claude.`);
  }
}

const MESES_LONGO = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const DIAS = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];

function dataHoje() {
  const d = new Date();
  return `${DIAS[d.getDay()]}, ${d.getDate()} de ${MESES_LONGO[d.getMonth()]}`;
}

/** Euros sem cêntimos para valores grandes nos rótulos curtos (ex.: 4 512 €). */
async function ultimos6Meses() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mesesAlvo = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(ano, hoje.getMonth() - i, 1);
    mesesAlvo.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  const anos = [...new Set(mesesAlvo.map(m => m.slice(0, 4)))];
  const series = {};
  for (const a of anos) {
    for (const s of await analise.movimentosMensais(a)) series[s.mes] = s;
  }
  return mesesAlvo.map(m => series[m] || { mes: m, receitas_centimos: 0, despesas_centimos: 0 });
}

async function refreshSaldo(container, naoLidas = 0) {
  const el = container.querySelector('#home-kpis');
  if (!el) return;
  const year = new Date().getFullYear().toString();
  const portalAntes = el.querySelector('#ck-portal')?.innerHTML;

  let kpis, evol, meses, atrasos, prest, agenda, tenants, orcSum, abertos, orcExec;
  try {
    [kpis, evol, meses, atrasos, prest, agenda, tenants, orcSum, abertos, orcExec] = await Promise.all([
      analise.kpisYTD(year),
      saldoBanco.evolucaoMensal(12),
      ultimos6Meses(),
      emAberto.quotasAtrasoTotal(),        // inclui anos anteriores (v2.15)
      emAberto.prestacoesAtraso().catch(() => []),
      manut.proximas(2).catch(() => []),
      store.listDocs('tenants'),
      orcamento.execucaoSumario(year).catch(() => null),
      contasAbertas.resumoPorCondomino().catch(() => []),   // v2.28.34
      orcamento.execucaoPorRubrica(year).catch(() => []),     // v2.28.45
    ]);
  } catch (e) {
    el.innerHTML = `<div class="dh-card">Erro a carregar o painel: ${escapeHtml(e?.message || String(e))}</div>`;
    return;
  }

  // ── Saldo: contexto em vez de percentagem a vermelho
  const saldo = kpis.saldoBancarioAtual_centimos;
  const doAno = evol.filter(p => p.mes.startsWith(year));
  const ref = doAno[0] || evol[0];
  const saldoCtx = ref && ref.mes !== evol[evol.length - 1]?.mes
    ? `Era ${formatMoney(ref.saldo_centimos)} no fim de ${MESES_LONGO[Number(ref.mes.slice(5, 7)) - 1]}`
    : 'Conta à ordem';

  // ── Cobrança: percentagem e valores com a MESMA base (meses já vencidos)
  const recVenc = kpis.recebidoVencido_centimos ?? kpis.recebidoYTD_centimos;
  const espVenc = kpis.esperadoYTD_centimos;
  const pctCob = espVenc > 0 ? Math.min(100, Math.round(recVenc / espVenc * 100)) : 100;

  // ── Mês corrente: frações com a quota paga
  const ativos = tenants.filter(t => !t.inativoEm);
  const hoje = new Date();
  const mref = `${year}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
  let pagasMes = 0, comQuota = 0;
  for (const t of ativos) {
    const q = typeof quotasLedger.quotaDoMes === 'function' ? quotasLedger.quotaDoMes(t, mref) : (t.rentByYear?.[year] || 0);
    if (!q) continue;
    comQuota++;
    const pago = (await quotasLedger.valorPagoNoMes(t.id, mref).catch(() => 0)) || 0;
    if (pago >= q - 100) pagasMes++;
  }
  const totalFalta = atrasos.reduce((s, a) => s + (a.totalEmFalta || 0), 0);
  // v2.28.34 · "Em atraso" inclui quotas, dívidas antigas, planos e acordos (igual ao quadro por condómino)
  const nAtraso = abertos?.length ? abertos.filter(a => a.totalAtraso > 0).length : atrasos.length;
  const totalAtrasoGeral = abertos?.length ? abertos.reduce((s, a) => s + a.totalAtraso, 0) : totalFalta;
  const marca = dg.pctAnoDecorrido(year);
  const orcOk = orcSum && orcSum.estado === 'aprovado' && orcSum.despesas?.orcado > 0;
  const pctDesp = orcOk ? Math.round(orcSum.despesas.realizado / orcSum.despesas.orcado * 100) : null;

  // ── Precisa de atenção
  const itens = [];
  if (atrasos.length) {
    itens.push({ cor: 'red', route: 'admin/avisos', icone: 'alerta',
      titulo: `${atrasos.length} fraç${atrasos.length > 1 ? 'ões' : 'ão'} em atraso · ${formatMoney(totalFalta)}`,
      sub: `${atrasos.slice(0, 3).map(a => a.fraction).join(' · ')}${atrasos.length > 3 ? '…' : ''} · enviar aviso` });
  }
  if (comQuota && pagasMes < comQuota && hoje.getDate() <= 8) {
    itens.push({ cor: 'gray', route: 'admin/quotas', icone: 'plano',
      titulo: `${comQuota - pagasMes} quota${comQuota - pagasMes > 1 ? 's' : ''} de ${MESES_LONGO[hoje.getMonth()]} por pagar`, sub: 'Prazo até dia 8' });
  }
  // v2.28.34 · planos de obras e acordos de pagamento em separado
  const prestPlanos = (abertos || []).filter(a => a.planos > 0);
  const prestAcordos = (abertos || []).filter(a => a.acordo > 0);
  if (prestPlanos.length) {
    const tp = prestPlanos.reduce((s, a) => s + a.planos, 0);
    itens.push({ cor: 'amber', route: 'admin/planos', icone: 'plano',
      titulo: `Prestações de planos em atraso · ${formatMoney(tp)}`,
      sub: `${prestPlanos.map(a => a.fraction).join(' · ')} · planos de pagamento` });
  } else if (prest.length && !abertos) {
    const tp = prest.reduce((s, p) => s + (p.totalPendente || 0), 0);
    itens.push({ cor: 'amber', route: 'admin/planos', icone: 'plano', titulo: `Prestações em atraso · ${formatMoney(tp)}`, sub: `${prest.length} fração(ões) em planos de pagamento` });
  }
  if (prestAcordos.length) {
    const tp = prestAcordos.reduce((s, a) => s + a.acordo, 0);
    itens.push({ cor: 'amber', route: 'admin/acordos', icone: 'plano',
      titulo: `Acordos de pagamento em atraso · ${formatMoney(tp)}`,
      sub: `${prestAcordos.map(a => a.fraction).join(' · ')}` });
  }
  for (const m of agenda) {
    const quando = m.estado === 'vencida' ? `vencida há ${Math.abs(m.diasAte)} dias`
      : (m.diasAte === 0 ? 'hoje' : `daqui a ${m.diasAte} dias`);
    itens.push({ cor: m.estado === 'vencida' ? 'red' : 'amber', route: 'admin/manutencao', icone: 'agenda',
      titulo: escapeHtml(m.nome), sub: `Agenda · ${m.proxima ? formatDate(m.proxima) : '—'} · ${quando}` });
  }
  // v2.28.36 · seguros (condomínio e frações)
  try {
    const [sc, fr] = await Promise.all([seguros.lerCondominio(), seguros.resumoFracoes()]);
    const semSeg = fr.filter(f => f.estado !== 'ok');
    const eCond = sc ? seguros.estadoApolice(sc) : 'sem';
    if (!sc || eCond === 'expirada' || eCond === 'a_expirar') {
      itens.push({ cor: !sc || eCond === 'expirada' ? 'red' : 'amber', route: 'admin/seguros', icone: 'alerta',
        titulo: !sc ? 'Seguro do condomínio por registar' : eCond === 'expirada' ? 'Seguro do condomínio expirado' : 'Seguro do condomínio renova em breve',
        sub: sc ? `${escapeHtml(sc.seguradora)} · apólice ${escapeHtml(sc.apolice)}` : 'Fica visível no portal dos condóminos' });
    }
    if (semSeg.length) {
      itens.push({ cor: 'amber', route: 'admin/seguros', icone: 'plano',
        titulo: `${semSeg.length} fraç${semSeg.length > 1 ? 'ões' : 'ão'} sem seguro de incêndio confirmado`,
        sub: `${semSeg.slice(0, 4).map(f => escapeHtml(f.fraction)).join(' · ')}${semSeg.length > 4 ? '…' : ''} · art. 1429.º CC` });
    }
  } catch (e) { /* sem dados de seguros */ }
  if (naoLidas > 0) {
    itens.push({ cor: 'blue', route: 'admin/comunicacoes', icone: 'mail',
      titulo: `${naoLidas} comunicaç${naoLidas > 1 ? 'ões' : 'ão'} por ler`, sub: 'Comunicações' });
  }
  const ICONES = {
    alerta: '<path d="M12 8v5M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
    plano: '<path d="M7 3h10v18l-5-3-5 3z"/>',
    agenda: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
    mail: '<path d="M4 6h16v12H4z"/><path d="m4 7 8 6 8-6"/>',
  };
  const atencao = itens.length ? itens.map(i => `
    <a class="ck-alert ck-alert-${i.cor === 'gray' ? 'blue' : i.cor}" data-route="${i.route}" href="#">
      <span class="ck-alert-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${ICONES[i.icone]}</svg></span>
      <span class="ck-alert-txt"><strong>${escHtml(i.titulo)}</strong><span>${i.sub}</span></span>
      <span class="ck-alert-go" aria-hidden="true">›</span>
    </a>`).join('')
    : `<div class="ck-ok">✓ Tudo em dia. Nada pendente.</div>`;

  const series = [
    { nome: 'Entradas', cor: dg.COR_ENTRADAS, valores: meses.map(m => m.receitas_centimos) },
    { nome: 'Saídas', cor: dg.COR_SAIDAS, valores: meses.map(m => m.despesas_centimos) },
  ];
  // v2.28.26 · "Ir para" com os mesmos grupos do menu
  const grupos = GRUPOS_ADMIN;

  el.innerHTML = `
    <a class="dh-card dh-saldo" data-route="admin/banco" href="#">
      <span class="dh-lbl">Saldo bancário</span>
      <div class="dh-big">${formatMoney(saldo)}</div>
      <div class="dh-sub">${saldoCtx}</div>
    </a>
    <a class="dh-card dh-cob" data-route="admin/quotas" href="#">
      <span class="dh-lbl">Cobrança ${year}</span>
      <div class="dh-big">${pctCob}%</div>
      <div class="dh-sub">${dg.eur0(recVenc)} recebidos de ${dg.eur0(espVenc)} já vencidos</div>
      ${dg.medidor(recVenc, espVenc || 1, 0, { inverso: true })}
    </a>
    <div class="dh-card dh-strip">
      <a href="#" data-route="admin/em-aberto"><span class="dh-lbl">Em atraso</span>
        <div class="dh-num ${nAtraso ? 'red' : ''}">${nAtraso ? `${nAtraso} fraç${nAtraso > 1 ? 'ões' : 'ão'}` : 'Ninguém'}</div>
        <div class="dh-mut">${nAtraso ? formatMoney(totalAtrasoGeral) + ' em falta' : 'tudo em dia'}</div></a>
      <a href="#" data-route="admin/quotas"><span class="dh-lbl">${MESES_LONGO[hoje.getMonth()]}</span>
        <div class="dh-num">${pagasMes} / ${comQuota}</div>
        <div class="dh-mut">quotas pagas · prazo dia 8</div></a>
      <a href="#" data-route="admin/analise"><span class="dh-lbl">Orçamento · despesas</span>
        <div class="dh-num">${pctDesp !== null ? pctDesp + '%' : '—'}</div>
        <div class="dh-mut">${pctDesp !== null ? `${dg.eur0(orcSum.despesas.realizado)} de ${dg.eur0(orcSum.despesas.orcado)} · esperado ${marca}%` : 'sem orçamento aprovado'}</div></a>
    </div>
    ${gaugeOrc.cartao(orcSum, orcExec, year, { extra: 'dh-orc' })}
    ${blocoAbertos(abertos)}
    <a class="dh-card dh-graf" data-route="admin/analise" href="#">
      <div class="dh-row"><span class="dh-lbl">Entradas e saídas · últimos 6 meses</span>${dg.legenda(series)}</div>
      ${dg.barrasMensais(meses.map(m => m.mes), series, { altura: 260 })}
      <div class="dh-mut">Passe o rato (ou toque) nas barras para ver os valores · detalhe em Análise ›</div>
    </a>
    ${evol.length > 1 ? `<a class="dh-card dh-evol" data-route="admin/banco" href="#">
      <div class="dh-row"><span class="dh-lbl">Evolução do saldo bancário · fim de cada mês</span><span class="dh-mut">${evol.length} meses</span></div>
      ${dg.linhaSaldo(evol.map(p => ({ mes: p.mes, valor_centimos: p.saldo_centimos })), { largura: 760, altura: 220 })}
      <div class="dh-mut">Passe o rato (ou toque) nos meses para ver o saldo · detalhe em Situação bancária ›</div>
    </a>` : ''}
    <section class="dh-card dh-aten">
      <span class="dh-lbl">Precisa de atenção</span>
      <div class="ck-alerts">${atencao}</div>
      <span class="dh-lbl" style="margin-top:6px">Atalhos</span>
      <div class="dh-atalhos">
        <button class="btn primary" data-action="registar-pagamento">+ Quota</button>
        <button class="btn" data-action="nova-despesa">+ Despesa</button>
        <button class="btn" data-route="admin/recibos">Recibos</button>
      </div>
      <span class="dh-lbl" style="margin-top:6px">Ir para</span>
      ${grupos.map(g => `<div class="dh-ir-g">${g.label}</div>
      <div class="dh-ir">${g.itens.map(it => { const b = it.route === 'admin/comunicacoes' ? naoLidas : 0; return `<a href="#" data-route="${it.route}"><span>${it.label}</span>${b ? `<span class="b">${b}</span>` : '<span aria-hidden="true">›</span>'}</a>`; }).join('')}</div>`).join('')}
      <div id="ck-portal" class="ck-portal" style="text-align:left">${portalAntes || 'A atualizar o portal dos condóminos…'}</div>
    </section>
  `;

  el.removeAttribute('aria-busy');
  motion.animarPainel(el);
  gaugeOrc.ativar(el);

  el.querySelectorAll('[data-route]').forEach(node => {
    node.addEventListener('click', (e) => {
      e.preventDefault();
      router.navigate(node.dataset.route);
    });
  });
  el.querySelectorAll('[data-pagar]').forEach(b => b.addEventListener('click', (e) => {
    e.preventDefault();
    modalRP.open({ tenantId: b.dataset.pagar, onSuccess: () => { refreshSaldo(container, naoLidas); resumoPublico.publicarAtual().catch(() => {}); } });
  }));
  el.querySelector('[data-action="registar-pagamento"]')?.addEventListener('click', () =>
    modalRP.open({ onSuccess: () => { refreshSaldo(container, naoLidas); resumoPublico.publicarAtual().catch(() => {}); } }));
  el.querySelector('[data-action="nova-despesa"]')?.addEventListener('click', () =>
    modalND.open({ onSuccess: () => { refreshSaldo(container, naoLidas); resumoPublico.publicarAtual().catch(() => {}); } }));
}

/** v2.28.34 · Valores em aberto por condómino (quotas, dívidas antigas, planos, acordos). */
function blocoAbertos(abertos) {
  if (!abertos?.length) return '';
  const comDivida = abertos.filter(a => a.totalAtraso > 0);
  const total = comDivida.reduce((s, a) => s + a.totalAtraso, 0);
  const partes = (a) => [
    a.quotas ? `Quotas ${formatMoney(a.quotas)}` : '',
    a.dividas ? `Dívidas antigas ${formatMoney(a.dividas)}` : '',
    a.planos ? `Planos ${formatMoney(a.planos)}` : '',
    a.acordo ? `Acordo ${formatMoney(a.acordo)}` : '',
  ].filter(Boolean).join(' · ');
  return `<section class="dh-card dh-abertos">
    <div class="dh-row"><span class="dh-lbl">Valores em aberto por condómino</span>
      <span class="dh-mut">${comDivida.length ? `${formatMoney(total)} em atraso` : 'ninguém em atraso'}</span></div>
    <div class="dh-ab-lista">${abertos.map(a => `
      <a href="#" class="dh-ab ${a.totalAtraso ? 'dev' : 'ok'}" data-pagar="${a.tenantId}" title="Registar pagamento">
        <span class="dh-ab-f"><b>${escapeHtml(a.fraction)}</b> ${escapeHtml(a.tenantName || '')}${a.temAcordo ? ' <span class="dh-ab-tag">acordo</span>' : ''}</span>
        <span class="dh-ab-d">${a.totalAtraso ? partes(a) : 'Sem valores em atraso'}${a.temAcordo ? ` · acordo por pagar ${formatMoney(a.acordoEmFalta)}` : ''}</span>
        <span class="dh-ab-v">${a.totalAtraso ? formatMoney(a.totalAtraso) : '✓'}</span>
      </a>`).join('')}</div>
    <div class="dh-mut">Toque num condómino para registar um pagamento · <a href="#" data-route="admin/em-aberto">Em aberto ›</a> · <a href="#" data-route="admin/acordos">Acordos ›</a></div>
  </section>`;
}

function escapeHtml(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
