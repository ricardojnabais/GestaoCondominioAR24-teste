/**
 * Coleção 'users' antiga (login anterior ao Firebase Auth) · v02.30
 *
 * Só leitura para a ficha do condómino e desativação. As contas de acesso ao portal vivem no
 * Firebase Auth e geram-se no PC com tools/contas-condominos.mjs (sem passwords conhecidas).
 * Removido na v02.30: criar conta com NIF, repor password = NIF, definir password, migrações.
 */

import * as store from '../store/local-store.js';
import { compararFracao } from '../utils/format.js';

/**
 * Listar todos os tenants com estado da conta (criada/sem conta).
 */
export async function listarUtilizadores() {
  const tenants = await store.listDocs('tenants');
  const users = await store.listDocs('users');
  const userByTenantId = {};
  for (const u of users) {
    if (u.tenantId) userByTenantId[u.tenantId] = u;
  }

  tenants.sort((a, b) => compararFracao(a.fraction, b.fraction));
  return tenants.map(t => ({
    tenant: t,
    user: userByTenantId[t.id] || null
  }));
}

/**
 * Desativar conta (impede login).
 */
export async function desativar(userId, operatorName) {
  const u = await store.getDoc('users', userId);
  if (!u) throw new Error('Utilizador não encontrado.');
  u.disabled = true;
  u.disabledEm = Date.now();
  u.disabledPor = operatorName || null;
  return await store.setDoc('users', u);
}

