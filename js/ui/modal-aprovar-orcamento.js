/**
 * Modal: Aprovar orçamento · v2.28
 *
 * A assembleia decide se a quota nova tem efeito retroativo a janeiro ou só
 * a partir de um mês. O modal obriga a escolher, mostra o impacto por fração
 * (quota atual → nova, diferença a acertar) e só deixa aprovar sem erros.
 */

import * as orcamento from '../modules/orcamento.js';
import { formatMoney } from '../utils/format.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

let modalEl = null;

/**
 * @param {object} orc  orçamento em rascunho
 * @param {(opts:{efeito:string, desdeMes:number}) => Promise<void>} onConfirm
 */
export function open(orc, onConfirm) {
  close();
  const mesAtual = String(new Date().getFullYear()) === String(orc.ano) ? new Date().getMonth() + 1 : 1;
  modalEl = document.createElement('div');
  modalEl.className = 'modal-overlay';
  modalEl.innerHTML = `
    <div class="modal modal-md">
      <div class="modal-head">
        <h2>Aprovar orçamento ${orc.ano}</h2>
        <button class="modal-close" id="ao-close" aria-label="Fechar">×</button>
      </div>
      <div class="modal-body">
        <p class="hint" style="margin-bottom:12px">Escolhe o que a assembleia deliberou sobre a quota nova.</p>
        <label class="ao-opt">
          <input type="radio" name="ao-efeito" value="retroativo">
          <span><strong>Retroativo a janeiro</strong><br>
          <small>Todos os meses de ${orc.ano} passam a valer a quota nova. Os meses já pagos ficam com a diferença por pagar.</small></span>
        </label>
        <label class="ao-opt">
          <input type="radio" name="ao-efeito" value="desde">
          <span><strong>A partir de</strong>
          <select id="ao-mes">${MESES.map((m, i) => `<option value="${i + 1}" ${i + 1 === Math.max(2, mesAtual) ? 'selected' : ''}>${m}</option>`).join('')}</select><br>
          <small>Os meses anteriores mantêm a quota provisória.</small></span>
        </label>
        <div id="ao-preview" style="margin-top:14px"></div>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" id="ao-cancel">Cancelar</button>
        <button class="btn primary" id="ao-submit" disabled>Aprovar</button>
      </div>
    </div>`;
  document.body.appendChild(modalEl);
  document.body.style.overflow = 'hidden';

  const $ = (s) => modalEl.querySelector(s);
  const opts = () => {
    const efeito = modalEl.querySelector('input[name="ao-efeito"]:checked')?.value || null;
    return { efeito, desdeMes: efeito === 'desde' ? parseInt($('#ao-mes').value, 10) : 1 };
  };

  const atualizar = async () => {
    const o = opts();
    const btn = $('#ao-submit');
    btn.disabled = true;
    if (!o.efeito) { $('#ao-preview').innerHTML = ''; return; }
    $('#ao-preview').innerHTML = '<div class="hint">A calcular…</div>';
    try {
      const sim = await orcamento.simularAprovacao(orc.id, o);
      $('#ao-preview').innerHTML = renderPreview(sim);
      btn.disabled = sim.erros.length > 0;
    } catch (e) {
      $('#ao-preview').innerHTML = `<div class="ao-erro">${esc(e.message)}</div>`;
    }
  };

  modalEl.querySelectorAll('input[name="ao-efeito"]').forEach(r => r.addEventListener('change', atualizar));
  $('#ao-mes').addEventListener('change', () => {
    modalEl.querySelector('input[value="desde"]').checked = true;
    atualizar();
  });
  $('#ao-close').addEventListener('click', close);
  $('#ao-cancel').addEventListener('click', close);
  $('#ao-submit').addEventListener('click', async () => {
    const o = opts();
    if (!o.efeito) return;
    const btn = $('#ao-submit');
    btn.disabled = true; btn.textContent = 'A aprovar…';
    try {
      await onConfirm(o);
      close();
    } catch (e) {
      btn.disabled = false; btn.textContent = 'Aprovar';
      $('#ao-preview').insertAdjacentHTML('afterbegin', `<div class="ao-erro">${esc(e.message)}</div>`);
    }
  });
}

export function close() {
  if (modalEl) { modalEl.remove(); modalEl = null; }
  document.body.style.overflow = '';
}

function renderPreview(sim) {
  const efeitoTxt = sim.efeito === 'desde'
    ? `Quota nova a partir de ${MESES[sim.desdeMes - 1]} de ${sim.ano}.`
    : `Quota nova em todos os meses de ${sim.ano}.`;
  const linhas = sim.linhas.map(l => `
    <tr>
      <td>${esc(l.fraction)}</td>
      <td class="n">${formatMoney(l.atual)}</td>
      <td class="n"><strong>${formatMoney(l.nova)}</strong></td>
      <td class="n">${l.diferenca_centimos ? formatMoney(l.diferenca_centimos) : '—'}</td>
    </tr>`).join('');
  return `
    ${sim.erros.map(e => `<div class="ao-erro">${esc(e)}</div>`).join('')}
    <div class="hint" style="margin-bottom:6px">${efeitoTxt}</div>
    <table class="ao-tab">
      <thead><tr><th>Fração</th><th class="n">Atual</th><th class="n">Nova</th><th class="n">Diferença a pagar</th></tr></thead>
      <tbody>${linhas}</tbody>
      <tfoot><tr><td colspan="3">Total de diferenças (meses já pagos)</td><td class="n">${formatMoney(sim.totalDiferenca_centimos)}</td></tr></tfoot>
    </table>
    <div class="hint" style="margin-top:8px">Os recibos já emitidos não mudam. As diferenças passam a aparecer em "Em aberto" e no portal de cada condómino.</div>`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
