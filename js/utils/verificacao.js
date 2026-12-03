/**
 * Código de verificação dos recibos · v2.28.11
 *
 * Formato: AR24-AAAA-NNN-XXXX  (ex.: AR24-2026-122-7F3K)
 *  - AAAA-NNN  ano e número sequencial do recibo
 *  - XXXX      4 caracteres calculados a partir dos dados do recibo (número,
 *              condómino, valor e data). Se alguém alterar um destes dados num
 *              PDF, o código deixa de bater certo com o que a app mostra.
 *
 * É determinístico: não é gravado, calcula-se sempre igual a partir do recibo,
 * por isso funciona também para todos os recibos já emitidos.
 */

const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';   // Crockford base32 (sem I, L, O, U)

function fnv1a(texto) {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function codigoVerificacao(recibo) {
  if (!recibo) return '';
  const numero = String(recibo.recibo_numero || '');
  const seq = recibo.recibo_seq || parseInt(numero, 10) || 0;
  const ano = String(recibo.ano || (recibo.data || '').slice(0, 4) || '');
  const base = [numero, recibo.tenantId || '', recibo.valor_centimos || 0, recibo.data || ''].join('|');
  let h = fnv1a(base);
  let sufixo = '';
  for (let i = 0; i < 4; i++) { sufixo += ALFABETO[h & 31]; h >>>= 5; }
  return `AR24-${ano}-${String(seq).padStart(3, '0')}-${sufixo}`;
}

/** Verifica se um código corresponde a um recibo (ignora maiúsculas, espaços e O/0, I/L/1). */
export function codigoConfere(recibo, codigo) {
  const norm = (s) => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return norm(codigoVerificacao(recibo)) === norm(codigo);
}
