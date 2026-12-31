'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Shield, Trash2, X } from 'lucide-react';
import { ACTIVITY_TYPES, FORM_FIELD_TYPES, USER_ROLES } from '@proflux/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface FormField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  options?: string[];
  unit?: string;
  conditionalOn?: {
    fieldKey: string;
    operator: 'eq' | 'neq' | 'gt' | 'lt' | 'in';
    value: string | number | boolean | string[];
  };
}

interface FormTemplate {
  id: string;
  code: string;
  name: string;
  activityType: string;
  activeVersion: number;
  fields: FormField[];
}

interface UserScopeItem {
  id?: string;
  clientId: string;
  unitId?: string | null;
  areaId?: string | null;
  equipmentId?: string | null;
}

interface UserItem {
  id: string;
  name: string;
  email: string;
  role: string;
  clientId: string | null;
  active: boolean;
  scopes?: UserScopeItem[];
}

interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  userRole: string | null;
  createdAt: string;
}

function slugifyKey(label: string) {
  return (
    label
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || `campo_${Date.now()}`
  );
}

export default function FormulariosPage() {
  const [forms, setForms] = useState<FormTemplate[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; clientId: string; name: string }>>([]);
  const [areas, setAreas] = useState<Array<{ id: string; unitId: string; name: string }>>([]);
  const [audits, setAudits] = useState<AuditItem[]>([]);

  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'INSPECTOR',
    clientId: '',
  });
  const [newFormTpl, setNewFormTpl] = useState({
    code: '',
    name: '',
    activityType: 'OUTRA',
    fieldLabel: 'Observação Técnica',
    fieldType: 'TEXTAREA',
  });

  // Form Version Builder Modal
  const [versionTpl, setVersionTpl] = useState<FormTemplate | null>(null);
  const [draftFields, setDraftFields] = useState<FormField[]>([]);
  const [newField, setNewField] = useState({
    label: '',
    type: 'TEXT',
    required: false,
    optionsCsv: '',
    unit: '',
    condFieldKey: '',
    condOperator: 'eq' as 'eq' | 'neq' | 'gt' | 'lt',
    condValue: '',
  });

  // Edit User & Scopes Modal
  const [editUser, setEditUser] = useState<UserItem | null>(null);
  const [editUserForm, setEditUserForm] = useState({
    name: '',
    role: 'INSPECTOR',
    clientId: '',
    password: '',
  });
  const [draftScopes, setDraftScopes] = useState<UserScopeItem[]>([]);
  const [newScope, setNewScope] = useState({ clientId: '', unitId: '', areaId: '' });

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [fRes, cRes, uRes, aRes] = await Promise.all([
      apiFetch<{ items: FormTemplate[] }>('/api/forms'),
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients'),
      apiFetch<{ items: Array<{ id: string; clientId: string; name: string }> }>('/api/units'),
      apiFetch<{ items: Array<{ id: string; unitId: string; name: string }> }>('/api/areas'),
    ]);
    setForms(fRes.items);
    setClients(cRes.items);
    setUnits(uRes.items);
    setAreas(aRes.items);
    apiFetch<{ items: UserItem[] }>('/api/users').then((r) => setUsers(r.items)).catch(() => {});
    apiFetch<{ items: AuditItem[] }>('/api/audit-logs?limit=25')
      .then((r) => setAudits(r.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    setSaving(true);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          name: userForm.name,
          email: userForm.email,
          password: userForm.password,
          role: userForm.role,
          clientId: userForm.clientId || null,
        }),
      });
      setUserForm({ name: '', email: '', password: '', role: 'INSPECTOR', clientId: '' });
      setMsg('Usuário criado com permissões RBAC configuradas.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao criar usuário.');
    } finally {
      setSaving(false);
    }
  };

  const toggleUserActive = async (u: UserItem) => {
    setErr(null);
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active }),
      });
      setMsg(`Usuário "${u.name}" ${!u.active ? 'ativado' : 'desativado'}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao atualizar usuário.');
    }
  };

  const openEditUserModal = (u: UserItem) => {
    setEditUser(u);
    setEditUserForm({
      name: u.name,
      role: u.role,
      clientId: u.clientId ?? '',
      password: '',
    });
    setDraftScopes(u.scopes ?? []);
    setNewScope({ clientId: '', unitId: '', areaId: '' });
  };

  const addDraftScope = () => {
    if (!newScope.clientId) return;
    setDraftScopes((prev) => [
      ...prev,
      {
        clientId: newScope.clientId,
        unitId: newScope.unitId || null,
        areaId: newScope.areaId || null,
      },
    ]);
    setNewScope({ clientId: '', unitId: '', areaId: '' });
  };

  const handleSaveUserAndScopes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    const pwd = editUserForm.password.trim();
    if (pwd.length > 0 && pwd.length < 8) {
      setErr('A nova senha deve ter no mínimo 8 caracteres (ou deixe em branco para manter a atual).');
      return;
    }
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      const payload: Record<string, unknown> = {
        name: editUserForm.name,
        role: editUserForm.role,
        clientId: editUserForm.clientId || null,
      };
      if (pwd.length >= 8) {
        payload.password = pwd;
      }
      await apiFetch(`/api/users/${editUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      await apiFetch(`/api/users/${editUser.id}/scopes`, {
        method: 'PUT',
        body: JSON.stringify({
          scopes: draftScopes.map((s) => ({
            clientId: s.clientId,
            unitId: s.unitId || null,
            areaId: s.areaId || null,
            equipmentId: s.equipmentId || null,
          })),
        }),
      });
      setEditUser(null);
      setMsg('Usuário e escopos de acesso atualizados com sucesso.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao salvar alterações do usuário.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/forms', {
        method: 'POST',
        body: JSON.stringify({
          code: newFormTpl.code.toUpperCase(),
          name: newFormTpl.name,
          activityType: newFormTpl.activityType,
          fields: [
            {
              key: slugifyKey(newFormTpl.fieldLabel),
              label: newFormTpl.fieldLabel,
              type: newFormTpl.fieldType,
              required: true,
            },
            {
              key: 'assinatura_executante',
              label: 'Assinatura do Executante',
              type: 'SIGNATURE',
              required: true,
            },
          ],
        }),
      });
      setNewFormTpl({ code: '', name: '', activityType: 'OUTRA', fieldLabel: 'Observação Técnica', fieldType: 'TEXTAREA' });
      setMsg('Novo formulário padronizado v1 publicado com sucesso.');
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao criar formulário.');
    }
  };

  const openVersionBuilder = (tpl: FormTemplate) => {
    setVersionTpl(tpl);
    setDraftFields(tpl.fields.map((f) => ({ ...f })));
    setNewField({
      label: '',
      type: 'TEXT',
      required: false,
      optionsCsv: '',
      unit: '',
      condFieldKey: '',
      condOperator: 'eq',
      condValue: '',
    });
  };

  const addDraftField = () => {
    if (!newField.label.trim()) return;
    const baseKey = slugifyKey(newField.label);
    const uniqueKey = draftFields.some((f) => f.key === baseKey)
      ? `${baseKey}_${draftFields.length + 1}`
      : baseKey;
    const options =
      newField.type === 'SINGLE_SELECT' ||
      newField.type === 'MULTI_SELECT' ||
      newField.type === 'SELECT_LIST'
        ? newField.optionsCsv
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean)
        : undefined;
    const conditionalOn =
      newField.condFieldKey && newField.condValue.trim()
        ? {
            fieldKey: newField.condFieldKey,
            operator: newField.condOperator,
            value:
              newField.condOperator === 'gt' || newField.condOperator === 'lt'
                ? Number(newField.condValue)
                : newField.condValue.trim(),
          }
        : undefined;

    setDraftFields((prev) => [
      ...prev,
      {
        key: uniqueKey,
        label: newField.label.trim(),
        type: newField.type,
        required: newField.required,
        ...(options && options.length > 0 ? { options } : {}),
        ...(newField.unit.trim() ? { unit: newField.unit.trim() } : {}),
        ...(conditionalOn ? { conditionalOn } : {}),
      },
    ]);
    setNewField({
      label: '',
      type: 'TEXT',
      required: false,
      optionsCsv: '',
      unit: '',
      condFieldKey: '',
      condOperator: 'eq',
      condValue: '',
    });
  };

  const handlePublishVersion = async () => {
    if (!versionTpl || draftFields.length === 0) return;
    setSaving(true);
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/forms/${versionTpl.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({ fields: draftFields }),
      });
      setMsg(`Versão v${versionTpl.activeVersion + 1} publicada para ${versionTpl.code}.`);
      setVersionTpl(null);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao publicar nova versão.');
    } finally {
      setSaving(false);
    }
  };

  const clientName = (id: string) => clients.find((c) => c.id === id)?.tradeName ?? id.slice(0, 8);
  const unitName = (id?: string | null) => (id ? units.find((u) => u.id === id)?.name ?? id.slice(0, 8) : 'Todas unidades');
  const areaName = (id?: string | null) => (id ? areas.find((a) => a.id === id)?.name ?? id.slice(0, 8) : 'Todas áreas');

  const scopeUnits = units.filter((u) => u.clientId === newScope.clientId);
  const scopeAreas = areas.filter((a) => a.unitId === newScope.unitId);

  return (
    <AppShell
      title="Formulários Versionados, Usuários & Auditoria"
      subtitle="Estrutura padronizada controlada pela administração, controle de acesso por perfil/escopo e trilha de auditoria"
    >
      {msg && (
        <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {msg}
        </div>
      )}
      {err && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
          {err}
        </div>
      )}

      {/* Versioned Form Templates */}
      <div className="mb-6">
        <h2 className="text-sm font-bold text-slate-900 mb-3">
          Formulários Padronizados ({forms.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
          {forms.map((f) => (
            <div key={f.id} className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="text-xs font-mono text-[#F96302] font-bold">
                    {f.code} · {f.activityType}
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">{f.name}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#04132B] text-white text-xs font-bold">
                    v{f.activeVersion}
                  </span>
                  <button
                    type="button"
                    onClick={() => openVersionBuilder(f)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Editar / Nova Versão
                  </button>
                </div>
              </div>
              <div className="mt-3 space-y-1">
                {f.fields.map((field) => (
                  <div key={field.key} className="text-xs text-slate-600 flex justify-between gap-2">
                    <span>
                      {field.label} {field.required && <span className="text-red-500">*</span>}
                      {field.conditionalOn && (
                        <span className="ml-1 text-[10px] text-amber-700 bg-amber-50 px-1 rounded">
                          se {field.conditionalOn.fieldKey} {field.conditionalOn.operator} {String(field.conditionalOn.value)}
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">{field.type}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Create new form template */}
        <form onSubmit={handleCreateTemplate} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="text-xs font-bold uppercase text-slate-700">Criar Novo Formulário Padronizado</div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
            <input
              required
              placeholder="Código (ex: FRM-PREV-01)"
              value={newFormTpl.code}
              onChange={(e) => setNewFormTpl({ ...newFormTpl, code: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
            />
            <input
              required
              placeholder="Nome do Formulário"
              value={newFormTpl.name}
              onChange={(e) => setNewFormTpl({ ...newFormTpl, name: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
            />
            <select
              value={newFormTpl.activityType}
              onChange={(e) => setNewFormTpl({ ...newFormTpl, activityType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
            >
              {ACTIVITY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input
              required
              placeholder="Label Campo Inicial"
              value={newFormTpl.fieldLabel}
              onChange={(e) => setNewFormTpl({ ...newFormTpl, fieldLabel: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
            />
            <select
              value={newFormTpl.fieldType}
              onChange={(e) => setNewFormTpl({ ...newFormTpl, fieldType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
            >
              {FORM_FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg bg-[#04132B] text-white text-xs font-semibold cursor-pointer"
          >
            Publicar Formulário v1
          </button>
        </form>
      </div>

      {/* User Management */}
      <form onSubmit={handleCreateUser} className="bg-white rounded-xl border border-slate-200 p-5 mb-6 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Cadastrar Novo Usuário (RBAC)</h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            required
            placeholder="Nome completo *"
            value={userForm.name}
            onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <input
            required
            type="email"
            placeholder="E-mail *"
            value={userForm.email}
            onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <input
            required
            type="password"
            minLength={8}
            placeholder="Senha (mín. 8 car.) *"
            value={userForm.password}
            onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <select
            value={userForm.role}
            onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            {USER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select
            value={userForm.clientId}
            onChange={(e) => setUserForm({ ...userForm, clientId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
          >
            <option value="">Cliente (obrigatório p/ CLIENT)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
          </select>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
        >
          {saving ? 'Criando...' : 'Criar Usuário'}
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold mb-3">Usuários Cadastrados ({users.length})</h3>
          <div className="space-y-2.5">
            {users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100 pb-2.5">
                <div>
                  <div className="font-semibold text-slate-900">
                    {u.name} {!u.active && <span className="text-red-500">(INATIVO)</span>}
                  </div>
                  <div className="text-slate-500">{u.email}</div>
                  {u.scopes && u.scopes.length > 0 && (
                    <div className="text-[10px] text-[#2B7FFF] mt-0.5 flex items-center gap-1">
                      <Shield className="w-3 h-3" />
                      {u.scopes.length} escopo(s) restrito(s)
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">{u.role}</span>
                  <button
                    type="button"
                    onClick={() => openEditUserModal(u)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    Editar / Escopos
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleUserActive(u)}
                    className="px-2 py-0.5 rounded border border-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    {u.active ? 'Desativar' : 'Ativar'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="text-sm font-bold mb-3">Trilha de Auditoria Recente</h3>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {audits.map((a) => (
              <div key={a.id} className="flex justify-between text-xs border-b border-slate-100 pb-2">
                <div>
                  <span className="font-mono font-bold text-slate-800">{a.action}</span>{' '}
                  <span className="text-slate-500">({a.entityType})</span>
                </div>
                <span className="text-slate-400">
                  {new Date(a.createdAt).toLocaleString('pt-BR')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Form Version Builder Modal */}
      {versionTpl && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-slate-200">
            <div className="px-6 py-4 bg-[#04132B] text-white flex items-center justify-between sticky top-0 z-10">
              <div>
                <h3 className="font-bold text-sm">
                  Construtor de Versão — {versionTpl.code} ({versionTpl.name})
                </h3>
                <p className="text-xs text-slate-300">
                  Publicará a versão <strong>v{versionTpl.activeVersion + 1}</strong> preservando versões anteriores.
                </p>
              </div>
              <button type="button" onClick={() => setVersionTpl(null)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              {/* Existing draft fields */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase text-slate-600">Campos desta versão ({draftFields.length})</div>
                {draftFields.map((f, idx) => (
                  <div key={f.key} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-bold text-slate-900">{idx + 1}. {f.label}</span>
                      {f.required && <span className="ml-1 text-red-500 font-bold">*</span>}
                      <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-200 font-mono text-[10px]">{f.type}</span>
                      {f.options && f.options.length > 0 && (
                        <span className="ml-2 text-slate-500">Opções: {f.options.join(', ')}</span>
                      )}
                      {f.conditionalOn && (
                        <span className="ml-2 text-amber-700">
                          [Condicional: {f.conditionalOn.fieldKey} {f.conditionalOn.operator} {String(f.conditionalOn.value)}]
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setDraftFields((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600 cursor-pointer"
                      title="Remover campo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Add Field Sub-panel */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                <div className="font-bold text-slate-800">Adicionar Novo Campo</div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <input
                    placeholder="Rótulo (ex: Desalinhamento)"
                    value={newField.label}
                    onChange={(e) => setNewField({ ...newField, label: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                  <select
                    value={newField.type}
                    onChange={(e) => setNewField({ ...newField, type: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    {FORM_FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <label className="inline-flex items-center gap-2 px-2">
                    <input
                      type="checkbox"
                      checked={newField.required}
                      onChange={(e) => setNewField({ ...newField, required: e.target.checked })}
                    />
                    Campo Obrigatório
                  </label>
                </div>

                {(newField.type === 'SINGLE_SELECT' ||
                  newField.type === 'MULTI_SELECT' ||
                  newField.type === 'SELECT_LIST') && (
                  <input
                    placeholder="Opções separadas por vírgula (ex: Bom, Regular, Crítico)"
                    value={newField.optionsCsv}
                    onChange={(e) => setNewField({ ...newField, optionsCsv: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                )}

                {(newField.type === 'NUMBER' || newField.type === 'PERCENTAGE') && (
                  <input
                    placeholder="Unidade de medida (opcional, ex: mm, %, bar)"
                    value={newField.unit}
                    onChange={(e) => setNewField({ ...newField, unit: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  />
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 border-t border-slate-200">
                  <select
                    value={newField.condFieldKey}
                    onChange={(e) => setNewField({ ...newField, condFieldKey: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">Regra condicional (opcional)</option>
                    {draftFields.map((f) => (
                      <option key={f.key} value={f.key}>Depende de: {f.label}</option>
                    ))}
                  </select>
                  <select
                    disabled={!newField.condFieldKey}
                    value={newField.condOperator}
                    onChange={(e) => setNewField({ ...newField, condOperator: e.target.value as 'eq' | 'neq' | 'gt' | 'lt' })}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-40"
                  >
                    <option value="eq">Igual a (=)</option>
                    <option value="neq">Diferente de (!=)</option>
                    <option value="lt">Menor que (&lt;)</option>
                    <option value="gt">Maior que (&gt;)</option>
                  </select>
                  <input
                    disabled={!newField.condFieldKey}
                    placeholder="Valor gatilho (ex: Crítico ou 40)"
                    value={newField.condValue}
                    onChange={(e) => setNewField({ ...newField, condValue: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-40"
                  />
                </div>

                <button
                  type="button"
                  onClick={addDraftField}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Incluir Campo na Versão
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setVersionTpl(null)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={saving || draftFields.length === 0}
                  onClick={handlePublishVersion}
                  className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  {saving ? 'Publicando...' : `Publicar Versão v${versionTpl.activeVersion + 1}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit User & Access Scopes Modal */}
      {editUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveUserAndScopes}
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto shadow-2xl border border-slate-200"
          >
            <div className="px-6 py-4 bg-[#04132B] text-white flex items-center justify-between sticky top-0">
              <div>
                <h3 className="font-bold text-sm">Editar Usuário & Escopos de Acesso</h3>
                <p className="text-xs text-slate-300">{editUser.email}</p>
              </div>
              <button type="button" onClick={() => setEditUser(null)} className="text-slate-300 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Nome</label>
                  <input
                    required
                    value={editUserForm.name}
                    onChange={(e) => setEditUserForm({ ...editUserForm, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Perfil (RBAC)</label>
                  <select
                    value={editUserForm.role}
                    onChange={(e) => setEditUserForm({ ...editUserForm, role: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    {USER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Empresa Principal (Portal CLIENT)</label>
                  <select
                    value={editUserForm.clientId}
                    onChange={(e) => setEditUserForm({ ...editUserForm, clientId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="">Nenhuma (usuário interno)</option>
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Redefinir Senha (opcional, mín. 8)</label>
                  <input
                    type="password"
                    minLength={8}
                    placeholder="Deixe vazio para manter"
                    value={editUserForm.password}
                    onChange={(e) => setEditUserForm({ ...editUserForm, password: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {/* Access Scopes */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="text-xs font-bold text-slate-800">
                  Restrição de Escopo por Empresa / Unidade / Área ({draftScopes.length})
                </div>
                <p className="text-[11px] text-slate-500">
                  Sem escopos configurados, perfis internos (ADMIN/MANAGER/SUPERVISOR/PCM/INSPECTOR) acessam os cadastros gerais. Adicione escopos abaixo para restringir o usuário a empresas ou unidades específicas.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
                  <select
                    value={newScope.clientId}
                    onChange={(e) => setNewScope({ clientId: e.target.value, unitId: '', areaId: '' })}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="">Selecionar Cliente</option>
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
                  </select>
                  <select
                    disabled={!newScope.clientId}
                    value={newScope.unitId}
                    onChange={(e) => setNewScope({ ...newScope, unitId: e.target.value, areaId: '' })}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-40"
                  >
                    <option value="">Todas Unidades</option>
                    {scopeUnits.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                  <select
                    disabled={!newScope.unitId}
                    value={newScope.areaId}
                    onChange={(e) => setNewScope({ ...newScope, areaId: e.target.value })}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white disabled:opacity-40"
                  >
                    <option value="">Todas Áreas</option>
                    {scopeAreas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                  <button
                    type="button"
                    disabled={!newScope.clientId}
                    onClick={addDraftScope}
                    className="px-3 py-2 rounded-lg bg-[#04132B] text-white font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    + Adicionar
                  </button>
                </div>

                {draftScopes.length > 0 && (
                  <div className="space-y-1.5">
                    {draftScopes.map((sc, idx) => (
                      <div key={idx} className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200 text-xs">
                        <span>
                          <strong>{clientName(sc.clientId)}</strong> · {unitName(sc.unitId)} · {areaName(sc.areaId)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDraftScopes((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditUser(null)} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#F96302] hover:bg-orange-600 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  {saving ? 'Salvando...' : 'Salvar Usuário e Escopos'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
