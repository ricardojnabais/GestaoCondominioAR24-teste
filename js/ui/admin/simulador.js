/**
 * Página: Simulador de repartição · Admin · v2.28.20
 *
 * Simula quanto cada fração paga de uma despesa, por permilagem ou em partes iguais.
 * Não grava nada na app: é uma ferramenta de cálculo (ex.: preparar uma quota extra
 * ou responder "quanto me toca desta obra?"). v2.28.21: descrição da simulação e
 * exportação para Excel (o Excel serve de registo).
 *
 * Arredondamento: cada parte é arredondada ao cêntimo e os cêntimos que sobram (ou faltam)
 * são atribuídos às frações com maior resto, para a soma dar exatamente o valor total.
 */

import * as store from '../../store/local-store.js';
import * as router from '../router.js';
import { icon } from '../icons.js';
import { exportarSimulacao } from '../../modules/export-simulacao.js';
import { formatMoney, parseMoney, compararFracao, letraFracao } from '../../utils/format.js';
import * as dialogo from '../dialogo.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Reparte `total` cêntimos pelos pesos dados (maior resto), devolvendo cêntimos inteiros.
 * @param {number} total
 * @param {number[]} pesos
 */
export function repartir(total, pesos) {
  const soma = pesos.reduce((s, p) => s + p, 0);
  if (!soma || !total) return pesos.map(() => 0);
  const exatos = pesos.map(p => total * p / soma);
  const base = exatos.map(v => Math.floor(v));
  let falta = total - base.reduce((s, v) => s + v, 0);
  const ordem = exatos.map((v, i) => ({ i, resto: v - Math.floor(v) })).sort((a, b) => b.resto - a.resto);
  for (let k = 0; falta > 0 && k < ordem.length; k++, falta--) base[ordem[k].i]++;
  return base;
}

let state = { descricao: '', valor: '', modo: 'permilagem' };
let ultimo = null;   // última simulação calculada (para exportar)

export async function render(container) {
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
      <main class="main main-pc pc-sim">
        <div class="page-header">
          <div class="page-title">
            <button class="btn-home-circle" id="back-home">${icon('ic-home', 'btn-home-icon')}</button>
            <div>
              <div class="breadcrumb">Ferramentas</div>
              <h1>Simulador de repartição</h1>
            </div>
            <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn" id="btn-print">Imprimir</button>
              <button class="btn primary" id="btn-excel">Exportar Excel</button>
            </div>
          </div>
        </div>

        <section class="dh-card sim-form">
          <div class="sim-aviso">Simulação: <strong>não fica registada nas contas</strong>. Para guardar, exporte para Excel.</div>
          <div class="field">
            <label for="sim-desc">Título da simulação</label>
            <input type="text" id="sim-desc" maxlength="80" placeholder="ex: Reparação da garagem" value="${esc(state.descricao)}">
          </div>
          <div class="field-row">
            <div class="field">
              <label for="sim-valor">Valor da despesa</label>
              <input type="text" id="sim-valor" inputmode="decimal" placeholder="0,00" value="${esc(state.valor)}">
            </div>
            <div class="field">
              <label>Forma de cálculo</label>
              <div class="sim-modos" role="radiogroup">
                <label class="sim-modo"><input type="radio" name="sim-modo" value="permilagem" ${state.modo === 'permilagem' ? 'checked' : ''}><span>Por permilagem</span></label>
                <label class="sim-modo"><input type="radio" name="sim-modo" value="igual" ${state.modo === 'igual' ? 'checked' : ''}><span>Partes iguais</span></label>
              </div>
            </div>
          </div>
        </section>

        <section class="dh-card" id="sim-resultado"></section>
      </main>
    </div>
  `;

  const tenants = (await store.listDocs('tenants'))
    .filter(t => !t.inativoEm && t.fraction)
    .sort((a, b) => compararFracao(a.fraction, b.fraction));

  const desenhar = () => {
    const total = parseMoney(state.valor) || 0;
    const pesosPerm = tenants.map(t => Number(t.permilage) || 0);
    const somaPerm = pesosPerm.reduce((s, p) => s + p, 0);
    const pesos = state.modo === 'permilagem' ? pesosPerm : tenants.map(() => 1);
    const partes = repartir(total, pesos);
    ultimo = {
      descricao: state.descricao.trim(), modo: state.modo, total_centimos: total,
      linhas: tenants.map((t, i) => ({ letra: letraFracao(t.fraction, t.letra) || '', fracao: t.fraction, permilagem: pesosPerm[i], valor_centimos: partes[i] })),
    };
    const el = container.querySelector('#sim-resultado');
    if (!tenants.length) { el.innerHTML = '<div class="dg-vazio">Sem condóminos ativos.</div>'; return; }
    const aviso = state.modo === 'permilagem' && somaPerm !== 1000
      ? `<div class="sim-alerta">A soma das permilagens é ${somaPerm} ‰ (deveria ser 1000 ‰). O cálculo usa a proporção de cada fração nesse total; confirme as permilagens em Definições › Condóminos.</div>` : '';
    el.innerHTML = `
      ${state.descricao ? `<h2 class="sim-titulo">${esc(state.descricao)}</h2>` : ''}
      <div class="dh-row"><span class="dh-lbl">${state.modo === 'permilagem' ? 'Repartição por permilagem' : `Repartição em partes iguais (${tenants.length} frações)`}</span>
        <span class="dh-mut">${total ? 'Total ' + formatMoney(total) : 'Escreva o valor da despesa'}</span></div>
      ${aviso}
      <div class="table-wrap">
        <table class="sim-tabela">
          <thead><tr><th>Fração</th><th class="num">Permilagem</th><th class="num">Valor a pagar</th></tr></thead>
          <tbody>
            ${tenants.map((t, i) => `<tr>
              <td><span class="sim-letra">${esc(letraFracao(t.fraction, t.letra) || '—')}</span>${esc(t.fraction)}</td>
              <td class="num">${pesosPerm[i]} ‰</td>
              <td class="num"><strong>${formatMoney(partes[i])}</strong></td>
            </tr>`).join('')}
          </tbody>
          <tfoot><tr><td>Total</td><td class="num">${somaPerm} ‰</td><td class="num">${formatMoney(partes.reduce((s, v) => s + v, 0))}</td></tr></tfoot>
        </table>
      </div>
      <div class="dh-mut" style="margin-top:8px">Valores arredondados ao cêntimo; a diferença de arredondamento é atribuída às frações com maior resto, para a soma dar o total exato.</div>
    `;
  };

  container.querySelector('#sim-valor').addEventListener('input', (e) => { state.valor = e.target.value; desenhar(); });
  container.querySelectorAll('input[name="sim-modo"]').forEach(r => r.addEventListener('change', (e) => { state.modo = e.target.value; desenhar(); }));
  container.querySelector('#btn-print').addEventListener('click', () => window.print());
  container.querySelector('#sim-desc').addEventListener('input', (e) => { state.descricao = e.target.value; desenhar(); });
  container.querySelector('#btn-excel').addEventListener('click', async () => {
    try {
      if (!state.descricao.trim() && !await dialogo.confirmar('A simulação não tem título. Exportar mesmo assim?')) return;
      await exportarSimulacao(ultimo);
    } catch (e) { await dialogo.avisar('Erro: ' + e.message); }
  });
  container.querySelector('#brand').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#back-home').addEventListener('click', () => router.navigate('admin/home'));
  container.querySelector('#hamburger').addEventListener('click', () => router.navigate('admin/home'));
  desenhar();
}
