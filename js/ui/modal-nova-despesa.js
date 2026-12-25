/**
 * Modal: Registar Despesa do Condomínio (saída).
 *
 * Permite escolher rúbrica (das ativas), introduzir valor, data, descrição.
 * Botão "+ Nova rúbrica" abre prompt para criar rúbrica on-the-fly.
 */

import * as rubricas from '../modules/rubricas.js';
import * as despesas from '../modules/despesas.js';
import * as auth from '../auth/local-auth.js';
import { todayISO, formatMoney, parseMoney } from '../utils/format.js';
import { escHtml } from '../utils/html.js';
import * as dialogo from './dialogo.js';

let modalEl = null;
let onSuccessCallback = null;

const METODOS = [
  { v: 'transferencia', l: 'Transferência bancária' },
  { v: 'debito',        l: 'Débito direto' },
  { v: 'mb',            l: 'Multibanco' },
  { v: 'cheque',        l: 'Cheque' },
  { v: 'numerario',     l: 'Numerário' },
  { v: 'outro',         l: 'Outro' }
];

export async function open(opts = {}) {
  onSuccessCallback = opts.onSuccess || null;
  if (modalEl) modalEl.remove();
  modalEl = document.createElement('div');
  modalEl.className = 'modal-overlay';
  modalEl.innerHTML = await buildHTML();
  document.body.appendChild(modalEl);
  document.body.style.overflow = 'hidden';
  bindEvents();
}

export function close() {
  if (modalEl) { modalEl.remove(); modalEl = null; }
  document.body.style.overflow = '';
}

async function buildHTML() {
  const ativas = await rubricas.ativas();
  const rubricasOpts = ativas.map(r =>
    `<option value="${r.id}">${escHtml(r.nome)}</option>`
  ).join('');

  const metodosOpts = METODOS.map(m =>
    `<option value="${m.v}">${m.l}</option>`
  ).join('');

  return `
    <div class="modal modal-md">
      <div class="modal-head">
        <h2>Registar Pagamento (Despesa)</h2>
        <button class="modal-close" id="nd-close">×</button>
      </div>

      <div class="modal-body">
        <div class="field">
          <label>
            Rúbrica
            <button type="button" class="link-mini" id="nd-new-rubrica">+ Nova rúbrica</button>
          </label>
          <select id="nd-rubrica">
            <option value="">— Escolher —</option>
            ${rubricasOpts}
          </select>
        </div>

        <div class="field-row">
          <div class="field">
            <label>Data do Pagamento</label>
            <input type="date" id="nd-data" value="${todayISO()}">
          </div>
          <div class="field">
            <label>Valor total</label>
            <input type="text" id="nd-valor" placeholder="0,00" inputmode="decimal">
          </div>
        </div>

        <!-- v2.28.19 · crédito disponível na rúbrica (notas de crédito) -->
        <div class="nd-credito" id="nd-credito" hidden>
          <label class="checkbox-label">
            <input type="checkbox" id="nd-usar-credito">
            <span>Usar crédito · <strong id="nd-credito-disp">0,00 €</strong> disponível nesta rúbrica</span>
          </label>
          <div class="field-row" id="nd-credito-campos" hidden>
            <div class="field">
              <label>Descontar do crédito</label>
              <input type="text" id="nd-cred-valor" placeholder="0,00" inputmode="decimal">
            </div>
            <div class="field">
              <label>Pago em dinheiro</label>
              <input type="text" id="nd-dinheiro" placeholder="0,00" inputmode="decimal">
            </div>
          </div>
          <div class="nd-credito-nota" id="nd-credito-nota"></div>
        </div>

        <div class="field">
          <label>Fornecedor / Destinatário</label>
          <input type="text" id="nd-fornecedor" placeholder="(opcional · usa nome da rúbrica se vazio)">
        </div>

        <div class="field">
          <label>Descrição</label>
          <input type="text" id="nd-descricao" placeholder="ex: Fatura abril, manutenção mensal...">
        </div>

        <div class="field">
          <label>Método de Pagamento</label>
          <select id="nd-metodo">
            ${metodosOpts}
          </select>
        </div>
      </div>

      <div class="modal-foot">
        <button class="btn ghost" id="nd-cancel">Cancelar</button>
        <button class="btn primary" id="nd-submit" disabled>Registar Despesa</button>
      </div>
    </div>
  `;
}

function bindEvents() {
  modalEl.querySelector('#nd-close').addEventListener('click', close);
  modalEl.querySelector('#nd-cancel').addEventListener('click', close);
  modalEl.addEventListener('click', (e) => { if (e.target === modalEl) close(); });

  const $ = (sel) => modalEl.querySelector(sel);
  const eurTxt = (c) => (c / 100).toFixed(2).replace('.', ',');
  let disponivel = 0;

  // v2.28.19 · repartição total = crédito + dinheiro
  const usarCredito = () => !$('#nd-credito').hidden && $('#nd-usar-credito').checked;
  const atualizarNota = () => {
    const total = parseMoney($('#nd-valor').value) || 0;
    const cred = usarCredito() ? (parseMoney($('#nd-cred-valor').value) || 0) : 0;
    const din = usarCredito() ? (parseMoney($('#nd-dinheiro').value) || 0) : total;
    const nota = $('#nd-credito-nota');
    if (!usarCredito()) { nota.textContent = ''; return true; }
    if (cred > disponivel) { nota.innerHTML = `<span class="nd-erro">O crédito a descontar é maior do que o disponível (${eurTxt(disponivel)} €).</span>`; return false; }
    if (cred + din !== total) { nota.innerHTML = `<span class="nd-erro">Crédito + dinheiro (${eurTxt(cred + din)} €) tem de dar o valor total (${eurTxt(total)} €).</span>`; return false; }
    nota.textContent = `Fica ${eurTxt(disponivel - cred)} € de crédito para pagamentos futuros. Só ${eurTxt(din)} € saem do banco.`;
    return true;
  };
  const checkSubmit = () => {
    const rubricaId = $('#nd-rubrica').value;
    const valor = parseMoney($('#nd-valor').value);
    const okCredito = atualizarNota();
    $('#nd-submit').disabled = !(rubricaId && valor > 0 && okCredito);
  };
  const preencherCredito = () => {
    const total = parseMoney($('#nd-valor').value) || 0;
    const cred = Math.min(disponivel, total);
    $('#nd-cred-valor').value = eurTxt(cred);
    $('#nd-dinheiro').value = eurTxt(total - cred);
  };
  const carregarCredito = async () => {
    const rid = $('#nd-rubrica').value;
    disponivel = rid ? await despesas.creditoDisponivel(rid).catch(() => 0) : 0;
    $('#nd-credito').hidden = disponivel <= 0;
    $('#nd-credito-disp').textContent = eurTxt(disponivel) + ' €';
    if (disponivel <= 0) $('#nd-usar-credito').checked = false;
    $('#nd-credito-campos').hidden = !usarCredito();
    if (usarCredito()) preencherCredito();
    checkSubmit();
  };
  $('#nd-rubrica').addEventListener('change', carregarCredito);
  $('#nd-valor').addEventListener('input', () => { if (usarCredito()) preencherCredito(); checkSubmit(); });
  $('#nd-usar-credito').addEventListener('change', () => {
    $('#nd-credito-campos').hidden = !usarCredito();
    if (usarCredito()) preencherCredito();
    checkSubmit();
  });
  $('#nd-cred-valor').addEventListener('input', () => {
    const total = parseMoney($('#nd-valor').value) || 0;
    const cred = parseMoney($('#nd-cred-valor').value) || 0;
    $('#nd-dinheiro').value = eurTxt(Math.max(0, total - cred));
    checkSubmit();
  });
  $('#nd-dinheiro').addEventListener('input', () => {
    const total = parseMoney($('#nd-valor').value) || 0;
    const din = parseMoney($('#nd-dinheiro').value) || 0;
    $('#nd-cred-valor').value = eurTxt(Math.max(0, total - din));
    checkSubmit();
  });

  modalEl.querySelector('#nd-new-rubrica').addEventListener('click', async (e) => {
    e.preventDefault();
    const nome = await dialogo.pedir('Nome da nova rúbrica:');
    if (!nome) return;
    try {
      const session = auth.getSession();
      const nova = await rubricas.criar({ nome: nome.trim() }, session?.operatorName);
      // Adicionar ao dropdown e selecionar
      const select = modalEl.querySelector('#nd-rubrica');
      const opt = document.createElement('option');
      opt.value = nova.id;
      opt.textContent = nova.nome;
      opt.selected = true;
      select.appendChild(opt);
      // Reordenar alfabeticamente (simples)
      const opts = Array.from(select.options).slice(1);  // ignorar "Escolher"
      opts.sort((a, b) => a.text.localeCompare(b.text));
      select.innerHTML = '<option value="">— Escolher —</option>';
      opts.forEach(o => select.appendChild(o));
      select.value = nova.id;
      carregarCredito();
    } catch (err) {
      await dialogo.avisar('Erro: ' + err.message);
    }
  });

  modalEl.querySelector('#nd-submit').addEventListener('click', submit);
}

async function submit() {
  const total = parseMoney(modalEl.querySelector('#nd-valor').value);
  const comCredito = !modalEl.querySelector('#nd-credito').hidden && modalEl.querySelector('#nd-usar-credito').checked;
  const credito = comCredito ? (parseMoney(modalEl.querySelector('#nd-cred-valor').value) || 0) : 0;
  const data = {
    rubricaId: modalEl.querySelector('#nd-rubrica').value,
    data: modalEl.querySelector('#nd-data').value,
    valor_centimos: total - credito,          // v2.28.19 · parte em dinheiro
    creditoUsado_centimos: credito,
    fornecedor: modalEl.querySelector('#nd-fornecedor').value.trim(),
    descricao: modalEl.querySelector('#nd-descricao').value.trim(),
    metodoPagamento: modalEl.querySelector('#nd-metodo').value
  };

  try {
    const session = auth.getSession();
    const d = await despesas.registar(data, session?.operatorName);
    close();
    await dialogo.avisar(`Despesa registada · ${formatMoney(d.valorTotal_centimos ?? d.valor_centimos)}${d.creditoUsado_centimos ? `\n(${formatMoney(d.valor_centimos)} em dinheiro + ${formatMoney(d.creditoUsado_centimos)} de crédito)` : ''}\nFornecedor: ${d.fornecedor}`);
    if (onSuccessCallback) onSuccessCallback(d);
  } catch (e) {
    await dialogo.avisar('Erro: ' + e.message);
  }
}
