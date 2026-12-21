'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { ACTIVITY_TYPES, FORM_FIELD_TYPES, USER_ROLES } from '@proflux/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

interface FormField {
  key: string;
  label: string;
  type: string;
  required: boolean;
}
interface FormTemplate {
  id: string;
  code: string;
  name: string;
  activityType: string;
  activeVersion: number;
  fields: FormField[];
}
interface UserItem {
  id: string;
  name: string;
  email: string;
  role: string;
  clientId: string | null;
  active: boolean;
}
interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  userRole: string | null;
  createdAt: string;
}

export default function FormulariosPage() {
  const [forms, setForms] = useState<FormTemplate[]>([]);
  const [users, setUsers] = useState<UserItem[]>([]);
  const [clients, setClients] = useState<Array<{ id: string; tradeName: string }>>([]);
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
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [fRes, cRes] = await Promise.all([
      apiFetch<{ items: FormTemplate[] }>('/api/forms'),
      apiFetch<{ items: Array<{ id: string; tradeName: string }> }>('/api/clients'),
    ]);
    setForms(fRes.items);
    setClients(cRes.items);
    apiFetch<{ items: UserItem[] }>('/api/users').then((r) => setUsers(r.items)).catch(() => {});
    apiFetch<{ items: AuditItem[] }>('/api/audit-logs?limit=20')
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
              key: 'campo_principal',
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

  const handleAddFieldVersion = async (tpl: FormTemplate) => {
    const label = window.prompt(`Adicionar novo campo na versão v${tpl.activeVersion + 1} de "${tpl.name}":`);
    if (!label || !label.trim()) return;
    setErr(null);
    try {
      const key = label
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      await apiFetch(`/api/forms/${tpl.id}/versions`, {
        method: 'POST',
        body: JSON.stringify({
          fields: [
            ...tpl.fields,
            { key: key || `campo_${Date.now()}`, label: label.trim(), type: 'TEXT', required: false },
          ],
        }),
      });
      setMsg(`Versão v${tpl.activeVersion + 1} publicada para ${tpl.code}.`);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Erro ao publicar nova versão.');
    }
  };

  return (
    <AppShell
      title="Formulários Versionados, Usuários & Auditoria"
      subtitle="Estrutura padronizada controlada pela administração, controle de acesso por perfil e trilha de auditoria"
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
                  <span className="text-xs font-mono text-[#F96302] font-bold">{f.code}</span>
                  <h3 className="text-sm font-bold text-slate-900">{f.name}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#04132B] text-white text-xs font-bold">
                    v{f.activeVersion}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddFieldVersion(f)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Nova Versão
                  </button>
                </div>
              </div>
              <div className="mt-3 space-y-1">
                {f.fields.map((field) => (
                  <div key={field.key} className="text-xs text-slate-600 flex justify-between">
                    <span>
                      {field.label} {field.required && <span className="text-red-500">*</span>}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{field.type}</span>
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
          <div className="space-y-2">
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2">
                <div>
                  <div className="font-semibold text-slate-900">
                    {u.name} {!u.active && <span className="text-red-500">(INATIVO)</span>}
                  </div>
                  <div className="text-slate-500">{u.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-slate-100 font-bold">{u.role}</span>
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
          <div className="space-y-2">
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
    </AppShell>
  );
}
