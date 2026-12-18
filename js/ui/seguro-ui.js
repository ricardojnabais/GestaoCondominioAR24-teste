/** v2.28.36 · peças de interface dos seguros (portal e administração). */
import * as seguros from '../modules/seguros.js';
import { formatMoney, parseMoney } from '../utils/format.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = (c) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');

export const CHIP = {
  ok: ['ok', '✓ Em vigor'], a_expirar: ['warn', 'Renova em breve'], expirado: ['bad', 'Expirado'],
  sem_edificio: ['warn', 'Falta o edifício'], em_falta: ['bad', 'Sem seguro'],
};
export function chip(estado) {
  const [c, t] = CHIP[estado] || ['neu', estado];
  return `<span class="seg-chip seg-${c}">${t}</span>`;
}

/** Formulário de uma apólice da fração. */
export function formApolice(s = {}) {
  return `<div class="seg-form" data-id="${esc(s.id || '')}">
    <div class="field-row">
      <div class="field"><label>Seguradora *</label><input type="text" data-k="seguradora" value="${esc(s.seguradora)}" placeholder="ex.: Aegon Santander"></div>
      <div class="field"><label>Produto</label><input type="text" data-k="produto" value="${esc(s.produto)}" placeholder="ex.: Proteção Lar"></div>
    </div>
    <div class="field-row">
      <div class="field"><label>N.º da apólice *</label><input type="text" data-k="apolice" value="${esc(s.apolice)}" inputmode="numeric"></div>
      <div class="field"><label>O que está seguro</label><select data-k="objeto">
        ${Object.entries(seguros.OBJETOS).map(([k, v]) => `<option value="${k}" ${(s.objeto || 'edificio') === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    </div>
    <div class="field-row">
      <div class="field"><label>Capital do edifício (€)</label><input type="text" data-k="capital" value="${eur(s.capital_centimos)}" inputmode="decimal" placeholder="ex.: 205 725,20"></div>
      <div class="field"><label class="seg-check"><input type="checkbox" data-k="incendio" ${s.incendio === false ? '' : 'checked'}> Inclui o risco de incêndio</label></div>
    </div>
    <div class="field-row">
      <div class="field"><label>Início</label><input type="date" data-k="inicio" value="${esc(s.inicio)}"></div>
      <div class="field"><label>Paga até / renova a *</label><input type="date" data-k="validade" value="${esc(s.validade)}"></div>
    </div>
    <div class="field"><label>Observações</label><input type="text" data-k="notas" value="${esc(s.notas)}" placeholder="opcional"></div>
  </div>`;
}

export function lerForm(el) {
  const v = (k) => el.querySelector(`[data-k="${k}"]`);
  return {
    id: el.dataset.id || undefined,
    seguradora: v('seguradora').value, produto: v('produto').value, apolice: v('apolice').value,
    objeto: v('objeto').value, incendio: v('incendio').checked,
    capital_centimos: parseMoney(v('capital').value) || 0,
    inicio: v('inicio').value, validade: v('validade').value, notas: v('notas').value,
  };
}

/** Linha de resumo de uma apólice. */
export function linhaApolice(s, acoes = '') {
  const e = seguros.estadoApolice(s);
  const cor = { em_vigor: 'ok', a_expirar: 'warn', expirada: 'bad', sem_data: 'neu' }[e];
  const txt = { em_vigor: 'Em vigor', a_expirar: 'Renova em breve', expirada: 'Expirada', sem_data: 'Sem data' }[e];
  return `<div class="seg-linha">
    <div class="seg-linha-t"><b>${esc(s.seguradora)}</b>${s.produto ? ` · ${esc(s.produto)}` : ''}<span class="seg-chip seg-${cor}">${txt}</span></div>
    <div class="seg-linha-s">Apólice ${esc(s.apolice)} · ${esc(seguros.OBJETOS[s.objeto] || '')}${s.incendio === false ? ' · <b>sem incêndio</b>' : ''}${s.capital_centimos ? ` · capital ${formatMoney(s.capital_centimos)}` : ''}${s.validade ? ` · até ${seguros.formatarData(s.validade)}` : ''}</div>
    ${acoes}</div>`;
}

/** Cartão do seguro do condomínio (portal e admin). */
export function cartaoCondominio(sc, { compacto = false } = {}) {
  if (!sc) return '';
  const e = seguros.estadoApolice(sc);
  const cor = { em_vigor: 'ok', a_expirar: 'warn', expirada: 'bad', sem_data: 'neu' }[e];
  const est = { em_vigor: 'Em vigor', a_expirar: 'Renova em breve', expirada: 'Expirada', sem_data: 'Em vigor' }[e];
  return `<div class="seg-cond">
    <div class="seg-cond-top"><span class="seg-cap">Seguro do condomínio · partes comuns</span><span class="seg-chip seg-${cor}">${est}</span></div>
    <div class="seg-cond-n">${esc(sc.seguradora)}${sc.produto ? ` · ${esc(sc.produto)}` : ''}</div>
    <div class="seg-cond-s">Apólice <b>${esc(sc.apolice)}</b>${sc.validade ? ` · válida até ${seguros.formatarData(sc.validade)}` : ''}</div>
    ${sc.telefoneSinistros ? `<a class="seg-tel" href="tel:${esc(sc.telefoneSinistros.replace(/\s+/g, ''))}">📞 Participar sinistro: <b>${esc(sc.telefoneSinistros)}</b></a>` : ''}
    ${!compacto && (sc.coberturas || []).length ? `<details class="seg-cob"><summary>Coberturas (${sc.coberturas.length})</summary>
      ${sc.coberturas.map(c => `<div class="seg-cob-l"><span>${esc(c.nome)}</span><span>${c.capital_centimos ? formatMoney(c.capital_centimos) : ''}${c.franquia ? ` <small>${esc(c.franquia)}</small>` : ''}</span></div>`).join('')}</details>` : ''}
    ${!compacto && sc.mediador ? `<div class="seg-cond-s">Mediador: ${esc(sc.mediador)}</div>` : ''}
    ${!compacto && sc.notas ? `<div class="seg-cond-s">${esc(sc.notas)}</div>` : ''}
  </div>`;
}

export const TEXTO_LEGAL = 'Por lei, cada fração tem de ter seguro contra o risco de incêndio do edifício (art. 1429.º do Código Civil). Se não o fizer, a administração tem de o contratar e cobrar-lhe o prémio. Indique aqui a apólice que cobre a sua fração (normalmente o multirriscos do crédito à habitação). O seguro do recheio é opcional.';
