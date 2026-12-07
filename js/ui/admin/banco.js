/**
 * Página: Banco · Admin
 *
 * Lista cronológica de TODOS os movimentos bancários do ano:
 *   - Recibos (entradas, exceto estornos que são saídas)
 *   - Outros recebimentos (entradas)
 *   - Pagamentos de despesa (saídas)
 *
 * Para cada linha calcula-se o saldo acumulado após o movimento.
 */

import * as exercicio from '../../modules/exercicio.js';
import * as store from '../../store/local-store.js';
import * as saldoBanco from '../../modules/saldo-banco.js';
import * as router from '../router.js';
import * as modalDR from '../modal-detalhe-recibo.js';
import { icon } from '../icons.js';
import { formatMoney, formatDate } from '../../utils/format.js';

let state = {
  ano: new Date().getFullYear().toString(),
  tipo: 'saidas'  // 'todos' | 'entradas' | 'saidas' · default em saídas (foco em pagamentos)
};

let containerRef = null;

export async function render(container) {
  containerRef = container;

  const anoOpts = await exercicio.opcoesAnoHTML(state.ano);  // v2.15 · anos dinâmicos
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
          <button class="btn-hamburger" id="hamburger"><span class="hl"></span><span class="hl"></span><span class="hl"></span></button>
        </div>
      </header>
      <main class="main main-pc pc-banco">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Movimentos do Exercício</div>
              <h1>Situação Bancária</h1>
            </div>
          </div>
        </div>

        <div id="saldo-resumo"></div>

        <div class="filters">
          <div class="filter-group">
            <label>Ano</label>
            <select id="f-ano">
              ${anoOpts}
            </select>
          </div>
          <div class="filter-group">
            <label>Tipo</label>
            <select id="f-tipo">
              <option value="todos" ${state.tipo === 'todos' ? 'selected' : ''}>Todos</option>
              <option value="entradas" ${state.tipo === 'entradas' ? 'selected' : ''}>Só entradas</option>
              <option value="saidas" ${state.tipo === 'saidas' ? 'selected' : ''}>Só saídas</option>
            </select>
          </div>
        </div>

        <div id="banco-lista"></div>
      </main>
    </div>
  `;

  await renderAll();

  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#hamburger').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#f-ano').addEventListener('change', (e) => { state.ano = e.target.value; renderAll(); });
  container.querySelector('#f-tipo').addEventListener('change', (e) => { state.tipo = e.target.value; renderAll(); });
}

async function renderAll() {
  const ano = state.ano;
  const { saldo, receitas, despesas, saldoInicial, saldoInicialEstimado, saldoConhecido, marco } = await saldoBanco.calcularSaldo(ano);

  // v2.19 · Bloco superior simplificado: o saldo calculado já bate com o BPI
  // (extrato BPI Net de 03/12/2026: 3.285,86 €), por isso deixa de haver o cartão
  // "Saldo real BPI" com a diferença. Ficam só as duas contas.
  const anoCorrente = String(new Date().getFullYear()) === String(ano);
  const poup = saldoConhecido?.contaPoupanca_centimos;
  const contasHtml = `
    <div class="bank-real-card bank-contas">
      <div class="brc-head">
        <span class="brc-lbl">Contas BPI${anoCorrente ? '' : ` · a 31/12/${ano}`}</span>
        <button class="btn-link" id="btn-edit-saldo-real" title="Registar o saldo do extrato BPI (necessário no Fecho de Exercício, a 31/12)">Registar saldo BPI</button>
      </div>
      <div class="bank-contas-grid">
        <div>
          <div class="bc-lbl">Conta à Ordem${anoCorrente ? '' : ''}</div>
          <div class="bc-val">${formatMoney(saldo)}</div>
          <div class="bc-sub">em gestão</div>
        </div>
        <div>
          <div class="bc-lbl">Conta Poupança</div>
          <div class="bc-val">${poup != null ? formatMoney(poup) : '—'}</div>
          <div class="bc-sub">reservado${poup != null && saldoConhecido?.data ? ` · registo de ${formatDate(saldoConhecido.data)}` : ''}</div>
        </div>
      </div>
    </div>
  `;

  // v2.19 · No ano do início de gestão (2026) os valores só contam desde o marco → asterisco.
  const ast = marco ? '*' : '';
  containerRef.querySelector('#saldo-resumo').innerHTML = `
    ${contasHtml}
    <div class="bank-summary">
      <div class="bs-lbl">${anoCorrente ? `Saldo atual · ${ano}` : `Saldo a 31/12/${ano}`}</div>
      <div class="bs-value">${formatMoney(saldo)}</div>
      <div class="bs-parts">
        <div><span class="bs-part-lbl">Saldo inicial a 1 de janeiro${ast}</span><span class="bs-part-val">${formatMoney(saldoInicial)}${saldoInicialEstimado ? ' <small title="Transitado do saldo calculado do ano anterior · fica definitivo no Fecho de Exercício">(provisório)</small>' : ''}</span></div>
        <div><span class="bs-part-lbl">Entradas${ast}</span><span class="bs-part-val rec">+ ${formatMoney(receitas)}</span></div>
        <div><span class="bs-part-lbl">Saídas${ast}</span><span class="bs-part-val desp">− ${formatMoney(despesas)}</span></div>
      </div>
      ${marco ? `<div class="bs-marco-hint">* Valores apenas posteriores a ${formatDate(marco.dataInicio)} (início de gestão na app). O saldo inicial é o saldo nessa data.</div>` : ''}
    </div>
  `;

  // Listener do botão de saldo real
  const btnEdit = containerRef.querySelector('#btn-edit-saldo-real');
  if (btnEdit) {
    btnEdit.addEventListener('click', () => abrirModalSaldoReal(saldoConhecido));
  }

  // Construir lista de movimentos
  // Quando é o ano do marco · só movimentos pós-go-live (importados têm excluirDoSaldo=true)
  const filtroMarco = marco ? (m => !m.excluirDoSaldo) : (m => true);

  const receipts = (await store.queryDocs('receipts', { ano })).filter(filtroMarco).map(r => ({
    id: r.id,
    data: r.data,
    descricao: r.descricao,
    detalhe: `${r.fraction || ''} · ${r.tenantName || ''} · RCB ${r.recibo_numero || ''}`,
    valor: r.valor_centimos,
    tipo: r.valor_centimos < 0 ? 'estorno' : 'recibo',
    sourceId: r.id,
    sourceCol: 'receipts',
    cancelado: r.cancelado
  }));

  const outros = (await store.queryDocs('outrosRecebimentos', { ano })).filter(o => !o.espelhoDeRecibo).filter(filtroMarco).map(o => ({
    id: 'o-' + o.id,
    data: o.data,
    descricao: o.descricao,
    detalhe: 'Outro recebimento',
    valor: o.valor_centimos,
    tipo: 'outro',
    sourceId: o.id,
    sourceCol: 'outrosRecebimentos'
  }));

  const despesasList = (await store.listDocs('pagamentosDespesa'))
    .filter(d => d.data && d.data.startsWith(ano))
    .filter(filtroMarco)
    // v2.28.19 · notas de crédito e despesas pagas só com crédito não movimentam o banco
    .filter(d => !d.notaCredito && (d.valor_centimos || 0) !== 0)
    .map(d => ({
      id: 'd-' + d.id,
      data: d.data,
      descricao: d.descricao,
      detalhe: d.estornoDe ? 'Estorno · reposição do pagamento' : `${d.fornecedor || 'Despesa'}${d.creditoUsado_centimos > 0 ? ` · + ${formatMoney(d.creditoUsado_centimos)} pagos com crédito` : ''}`,
      // v2.13 · pagamento = saída (−); estorno/anulação de pagamento = reposição (+)
      valor: d.estornoDe ? Math.abs(d.valor_centimos) : -Math.abs(d.valor_centimos),
      tipo: d.estornoDe ? 'estorno-despesa' : 'despesa',
      sourceId: d.id,
      sourceCol: 'pagamentosDespesa',
      cancelado: !!(d.cancelada || d.cancelado)
    }));

  let movimentos = [...receipts, ...outros, ...despesasList];

  // Ordenar por data crescente (para calcular saldo acumulado)
  movimentos.sort((a, b) =>
    (a.data || '').localeCompare(b.data || '') || (a.id || '').localeCompare(b.id || '')
  );

  // v2.13 · saldo acumulado calculado sobre TODOS os movimentos (antes do filtro),
  // como num extrato: o movimento anulado conta e o estorno repõe-no (soma 0).
  // Antes: o original anulado era ignorado E o estorno também descontava → a dobrar.
  let acumulado = saldoInicial;
  movimentos.forEach(m => {
    acumulado += m.valor;
    m.saldoApos = acumulado;
  });

  // Filtro por tipo (só afeta o que se mostra; o estorno de um pagamento fica junto das saídas)
  if (state.tipo === 'entradas') movimentos = movimentos.filter(m => m.valor > 0 && m.tipo !== 'estorno-despesa');
  if (state.tipo === 'saidas') movimentos = movimentos.filter(m => m.valor < 0 || m.tipo === 'estorno-despesa');

  // Mostrar do mais recente para o mais antigo
  movimentos.reverse();

  if (movimentos.length === 0) {
    containerRef.querySelector('#banco-lista').innerHTML = `
      <div class="placeholder">
        <h3>Sem movimentos para estes filtros</h3>
      </div>
    `;
    return;
  }

  const rowsHtml = movimentos.map(m => buildRow(m)).join('');
  containerRef.querySelector('#banco-lista').innerHTML = `
    <div class="bank-totals">
      <div class="bt-item">
        <div class="bt-lbl">Saldo inicial</div>
        <div class="bt-val">${formatMoney(saldoInicial)}</div>
      </div>
      <div class="bt-item">
        <div class="bt-lbl">Entradas</div>
        <div class="bt-val pos">+${formatMoney(receitas)}</div>
      </div>
      <div class="bt-item">
        <div class="bt-lbl">Saídas</div>
        <div class="bt-val neg">−${formatMoney(despesas)}</div>
      </div>
      <div class="bt-item">
        <div class="bt-lbl">Saldo actual</div>
        <div class="bt-val"><strong>${formatMoney(saldo)}</strong></div>
      </div>
    </div>
    <div class="movements">${rowsHtml}</div>
  `;

  // Click em linha de recibo abre o detalhe
  containerRef.querySelectorAll('.mov[data-source-col="receipts"]').forEach(el => {
    el.addEventListener('click', () => modalDR.open(el.dataset.sourceId, { onUpdate: () => renderAll() }));
  });
}

function buildRow(m) {
  const isIn = m.valor > 0;
  const sign = isIn ? 'in' : 'out';
  const ic = isIn ? 'ic-quota-in' : 'ic-payment-out';
  const cls = m.cancelado ? 'mov cancelled' : 'mov';
  const interactive = m.sourceCol === 'receipts' ? 'cursor:pointer' : '';

  return `
    <div class="${cls}" data-source-id="${m.sourceId}" data-source-col="${m.sourceCol}" style="${interactive}">
      <div class="mov-ic ${sign}">${icon(ic, 'm-ic')}</div>
      <div class="mov-txt">
        <div class="mov-title">
          ${m.cancelado ? '<span class="badge-cancelled">ANULADO</span> ' : ''}
          ${m.tipo === 'estorno-despesa' ? '<span class="badge-cancelled" style="background:var(--amber-light);color:#92400E">ESTORNO</span> ' : ''}
          ${m.descricao || m.detalhe}
        </div>
        <div class="mov-meta">${formatDate(m.data)} · ${m.detalhe}</div>
      </div>
      <div class="mov-right">
        <div class="mov-val ${isIn ? 'pos' : 'neg'}">${isIn ? '+' : ''}${formatMoney(m.valor)}</div>
        ${m.saldoApos !== undefined ? `<div class="mov-saldo">Saldo: ${formatMoney(m.saldoApos)}</div>` : ''}
      </div>
    </div>
  `;
}

/**
 * Abre modal para registar/atualizar o saldo real observado no BPI.
 */
function abrirModalSaldoReal(atual) {
  const hoje = new Date().toISOString().slice(0, 10);
  const modal = document.createElement('div');
  modal.className = 'modal-overlay';
  modal.innerHTML = `
    <div class="modal">
      <div class="modal-head">
        <h3>${atual ? 'Atualizar' : 'Registar'} Saldo Real BPI</h3>
        <button class="btn-close" id="sr-close">✕</button>
      </div>
      <div class="modal-body">
        <p class="orc-help">
          Introduz os saldos atuais lidos do BPI Net Empresas. Servem como ancoragem para detectar descalibração com o saldo calculado pela app.
        </p>
        <div class="modal-alert-warn">
          ⚠ <strong>Atenção:</strong> a alteração manual do saldo pode gerar discrepância com o saldo calculado pela app (recibos – despesas + saldo inicial). Usa apenas se queres ancorar ao valor real do banco.
        </div>
        <div class="field">
          <label>Data da observação</label>
          <input type="date" id="sr-data" value="${atual?.data || hoje}">
        </div>
        <div class="field-row">
          <div class="field">
            <label>Conta à Ordem (€)</label>
            <input type="text" id="sr-co" value="${atual ? (atual.contaOrdem_centimos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="7521,78">
          </div>
          <div class="field">
            <label>Conta Poupança (€)</label>
            <input type="text" id="sr-poup" value="${atual ? (atual.contaPoupanca_centimos / 100).toFixed(2).replace('.', ',') : '704,34'}" placeholder="704,34">
          </div>
        </div>
        <div class="field">
          <label>Notas (opcional)</label>
          <input type="text" id="sr-notas" value="${escapeAttr(atual?.notas || '')}" maxlength="100" placeholder="ex: posição integrada BPI">
        </div>
        <div id="sr-msg"></div>
      </div>
      <div class="modal-actions">
        <button class="btn ghost" id="sr-cancel">Cancelar</button>
        <button class="btn primary" id="sr-save">Guardar</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const close = () => modal.remove();
  modal.querySelector('#sr-close').addEventListener('click', close);
  modal.querySelector('#sr-cancel').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });

  modal.querySelector('#sr-save').addEventListener('click', async () => {
    const data = modal.querySelector('#sr-data').value;
    const co = eurToCent(modal.querySelector('#sr-co').value);
    const poup = eurToCent(modal.querySelector('#sr-poup').value);
    const notas = modal.querySelector('#sr-notas').value.trim();
    if (!data) {
      modal.querySelector('#sr-msg').innerHTML = '<div class="save-msg save-msg-error">Data obrigatória.</div>';
      return;
    }
    try {
      // v2.15 · corrigido: chamava setSaldoConhecido (não existe) → erro ao guardar.
      await saldoBanco.atualizarSaldoConhecido({
        dataISO: data,
        total_centimos: co,   // comparável com o saldo calculado: só a Conta à Ordem (poupança = reserva, como no resto da app)
        contaOrdem_centimos: co,
        contaPoupanca_centimos: poup,
        fonte: 'manual',
        notas,
      });
      close();
      await renderAll();
    } catch (e) {
      modal.querySelector('#sr-msg').innerHTML = `<div class="save-msg save-msg-error">${e.message}</div>`;
    }
  });
}

function eurToCent(s) {
  if (!s) return 0;
  const cleaned = String(s).replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  if (isNaN(n)) return 0;
  return Math.round(n * 100);
}

function escapeAttr(s) { return String(s || '').replace(/"/g, '&quot;'); }
