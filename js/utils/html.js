/**
 * Escape de texto para inserir em HTML (regra de segurança 6).
 * Usar SEMPRE em innerHTML / templates com texto vindo de pessoas
 * (comunicações, respostas, nomes, descrições, apólices…).
 */
const MAPA = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => MAPA[c]);
}
