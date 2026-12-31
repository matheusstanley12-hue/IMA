import type { FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { hasPermission, type Permission, type UserRole } from '@proflux/shared';
import type { AppDatabase } from '../db/index.js';
import { areas, equipments, operationalUnits, tags, users, userScopes } from '../db/schema.js';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  clientId: string | null;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser;
    user: AuthUser;
  }
}

let boundDb: AppDatabase | null = null;
const AUTH_CACHE_TTL_MS = 15_000;
const authUserCache = new Map<string, { expiresAt: number; user: AuthUser & { active: boolean } }>();

export function bindAuthDatabase(db: AppDatabase) {
  boundDb = db;
  authUserCache.clear();
}

export function invalidateAuthUserCache(userId?: string) {
  if (userId) authUserCache.delete(userId);
  else authUserCache.clear();
}

export async function authenticate(request: FastifyRequest, reply: FastifyReply) {
  try {
    await request.jwtVerify();
  } catch {
    return reply.code(401).send({ error: 'Não autenticado. Faça login novamente.' });
  }

  // Re-verify account status, role & tenant assignment live from DB (short 15s TTL cache, invalidated immediately on user updates)
  if (boundDb) {
    const now = Date.now();
    const cached = authUserCache.get(request.user.id);
    if (cached && cached.expiresAt > now) {
      if (!cached.user.active) {
        return reply.code(401).send({ error: 'Usuário inativo ou sessão revogada. Faça login novamente.' });
      }
      request.user = {
        id: cached.user.id,
        name: cached.user.name,
        email: cached.user.email,
        role: cached.user.role,
        clientId: cached.user.clientId,
      };
      return;
    }

    const [dbUser] = await boundDb
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        clientId: users.clientId,
        active: users.active,
      })
      .from(users)
      .where(eq(users.id, request.user.id));

    if (!dbUser || !dbUser.active) {
      authUserCache.delete(request.user.id);
      return reply.code(401).send({ error: 'Usuário inativo ou sessão revogada. Faça login novamente.' });
    }

    const fresh = {
      id: dbUser.id,
      name: dbUser.name,
      email: dbUser.email,
      role: dbUser.role as UserRole,
      clientId: dbUser.clientId ?? null,
      active: dbUser.active,
    };
    authUserCache.set(request.user.id, { expiresAt: now + AUTH_CACHE_TTL_MS, user: fresh });
    request.user = {
      id: fresh.id,
      name: fresh.name,
      email: fresh.email,
      role: fresh.role,
      clientId: fresh.clientId,
    };
  }
}

export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    await authenticate(request, reply);
    if (reply.sent) return;
    if (!hasPermission(request.user.role, permission)) {
      return reply.code(403).send({
        error: `Acesso negado. Permissão necessária: ${permission}`,
      });
    }
  };
}

export interface UserAccessScope {
  unrestricted: boolean;
  clientIds: string[];
  unitIds: string[];
  areaIds: string[];
  equipmentIds: string[];
}

export async function resolveUserScope(db: AppDatabase, user: AuthUser): Promise<UserAccessScope> {
  if (user.role === 'ADMIN' || user.role === 'MANAGER') {
    return { unrestricted: true, clientIds: [], unitIds: [], areaIds: [], equipmentIds: [] };
  }

  if (user.role === 'CLIENT') {
    if (!user.clientId) {
      return { unrestricted: false, clientIds: [], unitIds: [], areaIds: [], equipmentIds: [] };
    }
    const scopes = await db.select().from(userScopes).where(eq(userScopes.userId, user.id));
    return {
      unrestricted: false,
      clientIds: [user.clientId],
      unitIds: scopes.map((s) => s.unitId).filter((v): v is string => Boolean(v)),
      areaIds: scopes.map((s) => s.areaId).filter((v): v is string => Boolean(v)),
      equipmentIds: scopes.map((s) => s.equipmentId).filter((v): v is string => Boolean(v)),
    };
  }

  const scopes = await db.select().from(userScopes).where(eq(userScopes.userId, user.id));
  if (scopes.length === 0) {
    // Internal users (SUPERVISOR, PCM, INSPECTOR) with no explicit scope restrictions can access all active clients
    return { unrestricted: true, clientIds: [], unitIds: [], areaIds: [], equipmentIds: [] };
  }

  return {
    unrestricted: false,
    clientIds: [...new Set(scopes.map((s) => s.clientId))],
    unitIds: [...new Set(scopes.map((s) => s.unitId).filter((v): v is string => Boolean(v)))],
    areaIds: [...new Set(scopes.map((s) => s.areaId).filter((v): v is string => Boolean(v)))],
    equipmentIds: [...new Set(scopes.map((s) => s.equipmentId).filter((v): v is string => Boolean(v)))],
  };
}

export function canAccessClient(scope: UserAccessScope, clientId: string): boolean {
  if (scope.unrestricted) return true;
  return scope.clientIds.includes(clientId);
}

export function canAccessScope(
  scope: UserAccessScope,
  target: {
    clientId: string;
    unitId?: string | null;
    areaId?: string | null;
    equipmentId?: string | null;
  }
): boolean {
  if (scope.unrestricted) return true;
  if (!scope.clientIds.includes(target.clientId)) return false;
  if (target.unitId && scope.unitIds.length > 0 && !scope.unitIds.includes(target.unitId)) return false;
  if (target.areaId && scope.areaIds.length > 0 && !scope.areaIds.includes(target.areaId)) return false;
  if (target.equipmentId && scope.equipmentIds.length > 0 && !scope.equipmentIds.includes(target.equipmentId)) return false;
  return true;
}

/**
 * Validates strict parent-child hierarchy integrity so equipment/tags/activities
 * can NEVER be linked across mismatched clients, units, or areas.
 */
export async function validateHierarchyChain(
  db: AppDatabase,
  ids: {
    clientId?: string;
    unitId?: string;
    areaId?: string;
    tagId?: string;
    equipmentId?: string;
  }
): Promise<{
  ok: boolean;
  error?: string;
  resolved?: {
    clientId: string;
    unitId?: string;
    areaId?: string;
    tagId?: string;
    equipmentId?: string;
  };
}> {
  let resolvedClientId = ids.clientId;
  let resolvedUnitId = ids.unitId;
  let resolvedAreaId = ids.areaId;
  let resolvedTagId = ids.tagId;

  if (ids.equipmentId) {
    const [eqRow] = await db.select().from(equipments).where(eq(equipments.id, ids.equipmentId));
    if (!eqRow) return { ok: false, error: 'Equipamento não encontrado.' };
    if (ids.tagId && eqRow.tagId !== ids.tagId) {
      return { ok: false, error: 'Equipamento não pertence à TAG selecionada.' };
    }
    if (ids.areaId && eqRow.areaId !== ids.areaId) {
      return { ok: false, error: 'Equipamento não pertence à área selecionada.' };
    }
    if (ids.unitId && eqRow.unitId !== ids.unitId) {
      return { ok: false, error: 'Equipamento não pertence à unidade selecionada.' };
    }
    if (ids.clientId && eqRow.clientId !== ids.clientId) {
      return { ok: false, error: 'Equipamento não pertence ao cliente selecionado.' };
    }
    resolvedClientId = eqRow.clientId;
    resolvedUnitId = eqRow.unitId;
    resolvedAreaId = eqRow.areaId;
    resolvedTagId = eqRow.tagId;
  }

  if (resolvedTagId) {
    const [tagRow] = await db.select().from(tags).where(eq(tags.id, resolvedTagId));
    if (!tagRow) return { ok: false, error: 'TAG não encontrada.' };
    if (resolvedAreaId && tagRow.areaId !== resolvedAreaId) {
      return { ok: false, error: 'TAG não pertence à área selecionada.' };
    }
    if (resolvedUnitId && tagRow.unitId !== resolvedUnitId) {
      return { ok: false, error: 'TAG não pertence à unidade selecionada.' };
    }
    if (resolvedClientId && tagRow.clientId !== resolvedClientId) {
      return { ok: false, error: 'TAG não pertence ao cliente selecionado.' };
    }
    resolvedClientId = tagRow.clientId;
    resolvedUnitId = tagRow.unitId;
    resolvedAreaId = tagRow.areaId;
  }

  if (resolvedAreaId) {
    const [areaRow] = await db.select().from(areas).where(eq(areas.id, resolvedAreaId));
    if (!areaRow) return { ok: false, error: 'Área não encontrada.' };
    if (resolvedUnitId && areaRow.unitId !== resolvedUnitId) {
      return { ok: false, error: 'Área não pertence à unidade selecionada.' };
    }
    resolvedUnitId = areaRow.unitId;
  }

  if (resolvedUnitId) {
    const [unitRow] = await db
      .select()
      .from(operationalUnits)
      .where(eq(operationalUnits.id, resolvedUnitId));
    if (!unitRow) return { ok: false, error: 'Unidade operacional não encontrada.' };
    if (resolvedClientId && unitRow.clientId !== resolvedClientId) {
      return { ok: false, error: 'Unidade operacional não pertence ao cliente selecionado.' };
    }
    resolvedClientId = unitRow.clientId;
  }

  if (!resolvedClientId) {
    return { ok: false, error: 'Cliente não identificado na hierarquia.' };
  }

  return {
    ok: true,
    resolved: {
      clientId: resolvedClientId,
      unitId: resolvedUnitId,
      areaId: resolvedAreaId,
      tagId: resolvedTagId,
      equipmentId: ids.equipmentId,
    },
  };
}
