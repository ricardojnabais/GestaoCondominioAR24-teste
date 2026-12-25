/**
 * Modal: Registar Nota de Crédito · v2.28.19
 *
 * Quando pagámos a mais a um fornecedor, ele emite uma nota de crédito. O valor fica como
 * crédito na rúbrica escolhida e é usado em pagamentos futuros (no registo da despesa).
 * Não há movimento de dinheiro: o saldo bancário não muda.
 */

import * as rubricas from '../modules/rubricas.js';
import * as despesas from '../modules/despesas.js';
import * as auth from '../auth/local-auth.js';
import { todayISO, formatMoney, parseMoney } from '../utils/format.js';
import * as dialogo from './dialogo.js';

let modalEl = null;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export async function open(opts = {}) {
  const onSuccess = opts.onSuccess || null;
  if (modalEl) modalEl.remove();
  const ativas = await rubricas.ativas();
  modalEl = document.createElement('div');
  modalEl.className = 'modal-overlay';
  modalEl.innerHTML = `
    <div class="modal modal-md">
      <div class="modal-head">
        <h2>Registar Nota de Crédito</h2>
        <button class="modal-close" id="nc-close">×</button>
      </div>
      <div class="modal-body">
        <div class="info-card" style="margin-bottom:12px;font-size:13px">
          O valor fica como <strong>crédito na rúbrica</strong> e pode ser usado nos próximos pagamentos dessa rúbrica,
          até acabar. Não sai nem entra dinheiro do banco.
        </div>
        <div class="field">
          <label>Rúbrica</label>
          <select id="nc-rubrica">
            <option value="">— Escolher —</option>
            ${ativas.map(r => `<option value="${r.id}" ${opts.rubricaId === r.id ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}
          </select>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Data da nota de crédito</label>
            <input type="date" id="nc-data" value="${todayISO()}">
          </div>
          <div class="field">
            <label>Valor do crédito</label>
            <input type="text" id="nc-valor" placeholder="0,00" inputmode="decimal">
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Fornecedor</label>
            <input type="text" id="nc-fornecedor" placeholder="(opcional · usa o nome da rúbrica)">
          </div>
          <div class="field">
            <label>N.º do documento</label>
            <input type="text" id="nc-documento" placeholder="ex: NC 2026/154">
          </div>
        </div>
        <div class="field">
          <label>Descrição</label>
          <input type="text" id="nc-descricao" placeholder="ex: Acerto de consumos estimados de 2026">
        </div>
        <div class="nd-credito-nota" id="nc-disp"></div>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" id="nc-cancel">Cancelar</button>
        <button class="btn primary" id="nc-submit" disabled>Registar nota de crédito</button>
      </div>
    </div>`;
  document.body.appendChild(modalEl);
  document.body.style.overflow = 'hidden';

  const $ = (sel) => modalEl.querySelector(sel);
  const check = async () => {
    const rid = $('#nc-rubrica').value;
    $('#nc-submit').disabled = !(rid && parseMoney($('#nc-valor').value) > 0);
    if (rid) {
      const disp = await despesas.creditoDisponivel(rid).catch(() => 0);
      $('#nc-disp').textContent = disp > 0 ? `Esta rúbrica já tem ${formatMoney(disp)} de crédito disponível; o novo valor soma-se.` : '';
    } else {
      $('#nc-disp').textContent = '';
    }
  };
  $('#nc-rubrica').addEventListener('change', check);
  $('#nc-valor').addEventListener('input', check);
  $('#nc-close').addEventListener('click', close);
  $('#nc-cancel').addEventListener('click', close);
  modalEl.addEventListener('click', (e) => { if (e.target === modalEl) close(); });
  $('#nc-submit').addEventListener('click', async () => {
    try {
      const session = auth.getSession();
      const nc = await despesas.registarNotaCredito({
        rubricaId: $('#nc-rubrica').value,
        data: $('#nc-data').value,
        valor_centimos: parseMoney($('#nc-valor').value),
        fornecedor: $('#nc-fornecedor').value,
        documento: $('#nc-documento').value,
        descricao: $('#nc-descricao').value,
      }, session?.operatorName);
      const disp = await despesas.creditoDisponivel(nc.rubricaId);
      close();
      await dialogo.avisar(`Nota de crédito registada · ${formatMoney(nc.credito_centimos)}\nCrédito disponível em ${nc.rubricaNome}: ${formatMoney(disp)}`);
      if (onSuccess) onSuccess(nc);
    } catch (e) {
      await dialogo.avisar('Erro: ' + e.message);
    }
  });
  check();
}

export function close() {
  if (modalEl) { modalEl.remove(); modalEl = null; }
  document.body.style.overflow = '';
}
