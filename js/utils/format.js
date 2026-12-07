/**
 * Utilitários de formatação · €, datas, meses, etc.
 *
 * IMPORTANTE: a app guarda todos os valores monetários em CÊNTIMOS (integer).
 * Estas funções fazem a conversão para apresentação ao utilizador.
 */

const MESES_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
                  'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const MESES_PT_LONG = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
                       'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/**
 * Cêntimos → string formatada (ex: 4700 → "47,00 €")
 * @param {number} cents - valor em cêntimos
 * @param {boolean} symbol - incluir símbolo € (default true)
 */
export function formatMoney(cents, symbol = true) {
  if (cents === null || cents === undefined || isNaN(cents)) return symbol ? '— €' : '—';
  const v = (cents / 100).toLocaleString('pt-PT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return symbol ? `${v} €` : v;
}

/**
 * String "47,00" ou "47" → cêntimos (4700)
 * Aceita ponto ou vírgula como decimal.
 * v2.28.21 · aceita também separador de milhares em formato português:
 *   "3.215,77" → 321577 · "1.500" → 150000 · "1 500,00" → 150000.
 *   Antes, "3.215,77" era lido como 3,22 € (o ponto contava como decimal).
 *   Um ponto com 1–2 casas no fim continua a ser decimal ("47.50" → 4750).
 */
export function parseMoney(input) {
  if (typeof input === 'number') return Math.round(input * 100);
  let t = String(input).replace(/[€\s\u00A0]/g, '');
  if (t.includes(',')) {
    t = t.replace(/\./g, '').replace(',', '.');          // "3.215,77" → "3215.77"
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, '');                           // "1.500" / "12.345.678" → milhares
  }
  const n = parseFloat(t);
  if (isNaN(n)) return null;
  return Math.round(n * 100);
}

/**
 * Data ISO "2026-05-08" → "08/05/2026"
 */
export function formatDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Data ISO → "8 de Maio de 2026"
 */
export function formatDateLong(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  const mes = MESES_PT_LONG[parseInt(m) - 1] || m;
  return `${parseInt(d)} de ${mes} de ${y}`;
}

/**
 * Mês ano "2026-05" → "Maio 2026"
 */
export function formatMonth(monthRef, short = false) {
  if (!monthRef) return '—';
  const [y, m] = monthRef.split('-');
  const arr = short ? MESES_PT : MESES_PT_LONG;
  return `${arr[parseInt(m) - 1] || m} ${y}`;
}

/**
 * Hoje em formato ISO YYYY-MM-DD
 */
export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Mês atual em formato YYYY-MM
 */
export function currentMonthRef() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Gera array de meses YYYY-MM de um ano (12 elementos)
 */
export function monthsOfYear(year) {
  const y = String(year);
  return Array.from({ length: 12 }, (_, i) =>
    `${y}-${String(i + 1).padStart(2, '0')}`
  );
}

/**
 * Próximo mês YYYY-MM
 */
export function nextMonth(monthRef) {
  let [y, m] = monthRef.split('-').map(Number);
  m++;
  if (m > 12) { m = 1; y++; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

/**
 * Iniciais de um nome (para avatares)
 */
export function initials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Ordem das frações no prédio: R/C, 1.º … 4.º; Direito antes de Esquerdo (como no ficheiro de contas). */
export function ordemFracao(fr = '') {
  const s = String(fr).toLowerCase();
  let piso = 99;
  if (/r\s*\/\s*c/.test(s)) piso = 0;
  else { const m = s.match(/(\d+)/); if (m) piso = parseInt(m[1], 10); }
  const lado = /dt|dir/.test(s) ? 0 : (/esq/.test(s) ? 1 : 2);
  return piso * 10 + lado;
}
/** Comparador para ordenar listas pela fração (ordem do prédio). */
export function compararFracao(a, b) {
  return ordemFracao(a) - ordemFracao(b) || String(a || '').localeCompare(String(b || ''));
}


/**
 * Letra da fração na caderneta predial (Av. Amália Rodrigues, 24):
 * A R/C Dto · B R/C Esq · C 1.º Dto · D 1.º Esq · … · J 4.º Esq.
 * Um valor guardado no condómino (`tenant.letra`) tem prioridade.
 */
export function letraFracao(fraction, letraGuardada) {
  if (letraGuardada) return String(letraGuardada).toUpperCase();
  const s = String(fraction || '').toLowerCase();
  let piso = null;
  if (/r\s*\/\s*c/.test(s)) piso = 0;
  else { const m = s.match(/(\d+)/); if (m) piso = parseInt(m[1], 10); }
  const lado = /dt|dir/.test(s) ? 0 : (/esq/.test(s) ? 1 : null);
  if (piso === null || lado === null || piso > 12) return '';
  return String.fromCharCode(65 + piso * 2 + lado);
}

/** "1.º Esq" → "1.º Esquerdo"; "R/C Dto" → "R/C Direito". */
export function fracaoPorExtenso(fraction) {
  return String(fraction || '')
    .replace(/\bDto\.?$|\bDir\.?$/i, 'Direito')
    .replace(/\bEsq\.?$/i, 'Esquerdo')
    .replace(/(\d)\s*º/, '$1.º');
}
