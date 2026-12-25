#!/usr/bin/env node
/**
 * AR24 · Gestão das contas dos condóminos (corre no PC da administração)
 * ---------------------------------------------------------------------
 * Regras de segurança 1, 2 e 5:
 *  - não contém dados: lê tudo do Firebase com a chave de serviço;
 *  - a chave de serviço e o ficheiro de passwords ficam FORA do repositório
 *    (o script recusa caminhos dentro de uma pasta com .git);
 *  - passwords iniciais aleatórias (16 caracteres) + claim mustChangePassword,
 *    que as regras Firestore usam para impor a troca no 1.º acesso.
 *
 * Instalar (uma vez, nesta pasta):   npm install
 * Uso:
 *   node contas-condominos.mjs estado   --chave C:\Seguro\ar24-sa.json
 *   node contas-condominos.mjs iniciais --chave … --saida C:\Seguro\passwords.csv [--todos] [--sim]
 *   node contas-condominos.mjs nova <email> --chave … --saida C:\Seguro\passwords.csv [--sim]
 *   node contas-condominos.mjs ativar   --chave …
 *   node contas-condominos.mjs bloquear --chave … [--sim]
 *   node contas-condominos.mjs criar <email> --tenant <id> --chave … [--sim]
 *   node contas-condominos.mjs desativar|reativar <email> --chave … [--sim]   (v03.01 · liga/desliga o acesso ao portal)
 *     (v02.30) cria a conta de um condómino novo sem password conhecida; depois "Enviar reposição".
 *     (v02.30) quem nunca mudou a password fica com uma password aleatória que NINGUÉM conhece
 *     (não é gravada nem mostrada). O condómino escolhe a sua com "Esqueci-me da palavra-passe"
 *     no ecrã de entrada, ou a administração carrega em "Enviar reposição de password".
 *
 *  estado   · lista as contas de condómino e o estado da troca de password
 *  iniciais · define password aleatória + claim às contas que nunca mudaram a password
 *             (ou a todas com --todos). Sem --sim só mostra o que faria.
 *  nova     · o mesmo para uma conta (ex.: condómino novo ou esqueceu-se)
 *  ativar   · retira a claim a quem já escolheu a sua password (passwordAlteradaEm)
 *
 * As passwords geradas vão para o ficheiro --saida (CSV). Envie cada uma ao
 * respetivo condómino por canal privado e apague o ficheiro a seguir.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import admin from 'firebase-admin';

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const flag = (n) => args.includes(n);

function dentroDeRepositorio(p) {
  let d = path.dirname(path.resolve(p));
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return true;
    const pai = path.dirname(d);
    if (pai === d) return false;
    d = pai;
  }
}
function sair(msg) { console.error('✖ ' + msg); process.exit(1); }

const chave = opt('--chave') || process.env.GOOGLE_APPLICATION_CREDENTIALS;
if (!['estado', 'bloquear', 'criar', 'desativar', 'reativar', 'iniciais', 'nova', 'ativar'].includes(cmd)) {
  sair('Comando: estado | bloquear | criar <email> --tenant <id> | desativar|reativar <email> | iniciais | nova <email> | ativar   (ver o topo do ficheiro)');
}
if (!chave || !fs.existsSync(chave)) sair('Indique a chave de serviço com --chave <ficheiro.json> (fora do repositório).');
if (dentroDeRepositorio(chave)) sair('A chave de serviço está dentro de um repositório git. Mova-a para fora (regra 5).');

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(chave, 'utf8'))) });
const auth = admin.auth();
const db = admin.firestore();

const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!#%+=?';
function passwordAleatoria(n = 16) {
  const bytes = crypto.randomBytes(n * 2);
  let s = '';
  for (let i = 0; s.length < n; i++) {
    const b = bytes[i % bytes.length];
    if (b < 256 - (256 % ALFABETO.length)) s += ALFABETO[b % ALFABETO.length];
    if (i > n * 8) return passwordAleatoria(n);
  }
  return s;
}

async function contasCondomino() {
  const out = [];
  let token;
  do {
    const r = await auth.listUsers(1000, token);
    for (const u of r.users) {
      const c = u.customClaims || {};
      if (c.role === 'condomino' && c.tenantId) out.push(u);
    }
    token = r.pageToken;
  } while (token);
  return out;
}

/** Nunca mudou a password? (tokens válidos desde a criação, com 5 min de margem) */
function nuncaMudou(u) {
  const criada = Date.parse(u.metadata.creationTime || 0);
  const validos = Date.parse(u.tokensValidAfterTime || 0);
  return !validos || Math.abs(validos - criada) < 5 * 60 * 1000;
}

/** v02.30 · Estado de uma conta bloqueada: já escolheu password nova (entrou ou repôs depois do bloqueio)? */
function repostaDepoisDoBloqueio(u) {
  const b = Number(u.customClaims?.pwdBloqueadaEm || 0);
  const entrou = Date.parse(u.metadata.lastSignInTime || 0);
  const validos = Date.parse(u.tokensValidAfterTime || 0);
  return entrou > b || validos > b + 60 * 1000;
}

async function bloquear(u) {
  await auth.updateUser(u.uid, { password: passwordAleatoria(32) });   // não é gravada nem mostrada
  await auth.revokeRefreshTokens(u.uid);                               // termina sessões abertas
  const { mustChangePassword, pwdDefinidaEm, ...resto } = u.customClaims || {};
  await auth.setCustomUserClaims(u.uid, { ...resto, pwdBloqueadaEm: Date.now() });
}

async function lerTenant(id) {
  const d = await db.collection('tenants').doc(id).get();
  return d.exists ? d.data() : {};
}

function linhaCsv(campos) { return campos.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';'); }

async function definirInicial(u, linhas) {
  const pwd = passwordAleatoria();
  const agora = Date.now();
  await auth.updateUser(u.uid, { password: pwd });
  await auth.setCustomUserClaims(u.uid, { ...(u.customClaims || {}), mustChangePassword: true, pwdDefinidaEm: agora });
  const t = await lerTenant(u.customClaims.tenantId);
  linhas.push(linhaCsv([t.fraction || '', t.name || '', u.email, pwd]));
}

function gravarSaida(linhas) {
  const saida = opt('--saida');
  if (!saida) sair('Indique o ficheiro de saída com --saida <ficheiro.csv> (fora do repositório).');
  if (dentroDeRepositorio(saida)) sair('O ficheiro de saída não pode ficar dentro de um repositório git (regra 1).');
  fs.writeFileSync(saida, '\ufeff' + linhaCsv(['Fração', 'Nome', 'Email', 'Password inicial']) + '\n' + linhas.join('\n') + '\n', { mode: 0o600 });
  console.log(`✔ ${linhas.length} password(s) em ${saida}. Envie-as por canal privado e apague o ficheiro.`);
}

const contas = await contasCondomino();

if (cmd === 'estado') {
  for (const u of contas) {
    const c = u.customClaims;
    const t = await lerTenant(c.tenantId);
    const estado = u.disabled ? 'DESATIVADA (sem acesso ao portal)' : c.pwdBloqueadaEm
      ? (repostaDepoisDoBloqueio(u) ? 'ok (escolheu password nova)' : 'BLOQUEADA · a aguardar que peça reposição')
      : c.mustChangePassword
      ? (Number(t.passwordAlteradaEm || 0) > Number(c.pwdDefinidaEm || 0) ? 'já trocou · falta ativar' : 'à espera da troca')
      : (nuncaMudou(u) ? 'NUNCA MUDOU A PASSWORD (inicial antiga)' : 'ok');
    const ult = u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime).toISOString().slice(0, 10) : 'nunca entrou';
    console.log(`${(t.fraction || c.tenantId).padEnd(14)} ${u.email.padEnd(34)} ${ult.padEnd(13)} ${estado}`);
  }
} else if (cmd === 'bloquear') {
  const alvo = contas.filter(u => u.customClaims.admin !== true && !u.customClaims.pwdBloqueadaEm
    && !u.customClaims.mustChangePassword && nuncaMudou(u));
  console.log(`${alvo.length} conta(s) a bloquear (password antiga deixa de funcionar):`);
  alvo.forEach(u => console.log('  · ' + u.email));
  if (!flag('--sim')) { console.log('\n(simulação) Repita com --sim para aplicar.'); process.exit(0); }
  for (const u of alvo) { await bloquear(u); console.log(`✔ bloqueada: ${u.email}`); }
  console.log(`\n${alvo.length} conta(s) bloqueada(s). Cada condómino escolhe a password com "Esqueci-me da palavra-passe",\nou carregue em "Enviar reposição de password" na ficha (Condóminos).`);
} else if (cmd === 'criar') {
  const email = (args[1] || '').trim().toLowerCase();
  const tenantId = opt('--tenant');
  if (!email || !email.includes('@')) sair('Indique o email: criar <email> --tenant <id>');
  if (!tenantId) sair('Indique o condómino: --tenant <id> (aparece ao gravar o condómino novo)');
  const t = await db.collection('tenants').doc(tenantId).get();
  if (!t.exists) sair(`Não existe o condómino ${tenantId}.`);
  if (String(t.data().email || '').trim().toLowerCase() !== email) sair('O email não é o que está na ficha desse condómino. Corrija a ficha primeiro.');
  if (contas.some(u => u.customClaims.tenantId === tenantId)) sair('Esse condómino já tem conta. Use "Enviar reposição de password" na ficha.');
  try { await auth.getUserByEmail(email); sair('Já existe uma conta com esse email.'); } catch (e) { if (e?.code !== 'auth/user-not-found') throw e; }
  console.log(`Criar conta para ${t.data().fraction || tenantId} · ${email}`);
  if (!flag('--sim')) { console.log('(simulação) Repita com --sim para aplicar.'); process.exit(0); }
  const u = await auth.createUser({ email, password: passwordAleatoria(32) });   // ninguém conhece esta password
  await auth.setCustomUserClaims(u.uid, { role: 'condomino', tenantId, pwdBloqueadaEm: Date.now() });
  console.log(`✔ conta criada. Agora: ficha do condómino → "Enviar reposição de password".`);
} else if (cmd === 'desativar' || cmd === 'reativar') {
  const email = (args[1] || '').trim().toLowerCase();
  const u = contas.find(x => x.email === email);
  if (!u) sair('Não há conta de condómino com esse email.');
  const desligar = cmd === 'desativar';
  console.log(`${desligar ? 'Desativar' : 'Reativar'} o acesso ao portal de ${email}`);
  if (!flag('--sim')) { console.log('(simulação) Repita com --sim para aplicar.'); process.exit(0); }
  await auth.updateUser(u.uid, { disabled: desligar });
  if (desligar) await auth.revokeRefreshTokens(u.uid);
  console.log(`✔ acesso ${desligar ? 'desativado' : 'reativado'}.`);
} else if (cmd === 'iniciais') {
  const alvo = flag('--todos') ? contas : contas.filter(u => nuncaMudou(u) && !u.customClaims.mustChangePassword);
  console.log(`${alvo.length} conta(s) a receber password nova:`);
  alvo.forEach(u => console.log('  · ' + u.email));
  if (!flag('--sim')) { console.log('\n(simulação) Repita com --sim para aplicar.'); process.exit(0); }
  const linhas = [];
  for (const u of alvo) await definirInicial(u, linhas);
  gravarSaida(linhas);
} else if (cmd === 'nova') {
  const email = (args[1] || '').toLowerCase();
  const u = contas.find(x => x.email.toLowerCase() === email);
  if (!u) sair('Não há conta de condómino com esse email.');
  if (!flag('--sim')) { console.log(`(simulação) ${email} receberia password nova. Repita com --sim.`); process.exit(0); }
  const linhas = [];
  await definirInicial(u, linhas);
  gravarSaida(linhas);
} else if (cmd === 'ativar') {
  let n = 0;
  for (const u of contas) {
    const c = u.customClaims;
    if (!c.mustChangePassword) continue;
    const t = await lerTenant(c.tenantId);
    if (Number(t.passwordAlteradaEm || 0) > Number(c.pwdDefinidaEm || 0)) {
      const { mustChangePassword, pwdDefinidaEm, ...resto } = c;
      await auth.setCustomUserClaims(u.uid, resto);
      console.log(`✔ ativado: ${u.email}`);
      n++;
    }
  }
  console.log(n ? `${n} conta(s) ativada(s).` : 'Ninguém novo para ativar.');
}
process.exit(0);
