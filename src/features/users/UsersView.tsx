import React, { useEffect, useMemo, useState } from 'react';
import { UserPlus, Edit3, Shield, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui/Modal';
import { StatusText } from '../../components/ui/StatusIndicator';
import { formatDateTime } from '../../lib/format';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '../../lib/permissions';
import { useParkStore } from '../../store/ParkStoreContext';
import type { AppRole, StaffUser } from '../../types/ecopark';

const ALL_ROLES: AppRole[] = ['admin', 'reception', 'controle', 'caissier', 'responsable'];

interface UsersViewProps {
  routeSegments?: string[];
  onSubPathChange?: (segments: string[]) => void;
}

export function UsersView({ routeSegments, onSubPathChange }: UsersViewProps = {}) {
  const { state, createStaffUser, updateStaffUser, resetStaffPassword } = useParkStore();
  const tz = state.settings.timezone;

  const [createOpen, setCreateOpen] = useState(() => routeSegments?.[0] === 'nouveau-compte');
  const [editUser, setEditUser] = useState<StaffUser | null>(() => {
    if (routeSegments?.[0] === 'edition' && routeSegments[1]) {
      return (
        state.users.find(
          (u) => u.username.toLowerCase() === routeSegments[1].toLowerCase()
        ) ?? null
      );
    }
    return null;
  });
  const [userQuery, setUserQuery] = useState('');

  const closeCreateModal = () => {
    setCreateOpen(false);
    onSubPathChange?.([]);
  };

  const closeEditModal = () => {
    setEditUser(null);
    onSubPathChange?.([]);
  };

  const filteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    if (!q) return state.users;
    return state.users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        u.roles.some((r) => ROLE_LABELS[r].toLowerCase().includes(q))
    );
  }, [state.users, userQuery]);

  // Create form
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [roles, setRoles] = useState<AppRole[]>(['reception']);

  // Edit form
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRoles, setEditRoles] = useState<AppRole[]>([]);
  const [editActive, setEditActive] = useState(true);
  const [resetPwd, setResetPwd] = useState('');
  const [creating, setCreating] = useState(false);
  const [resettingPwd, setResettingPwd] = useState(false);

  const toggleRole = (list: AppRole[], role: AppRole, setter: (r: AppRole[]) => void) => {
    if (list.includes(role)) {
      setter(list.filter((r) => r !== role));
    } else {
      setter([...list, role]);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await createStaffUser({ fullName, username, email, phone, password, roles });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message);
      closeCreateModal();
      setFullName('');
      setUsername('');
      setEmail('');
      setPhone('');
      setPassword('');
      setRoles(['reception']);
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (u: StaffUser) => {
    setEditUser(u);
    onSubPathChange?.(['edition', u.username]);
    setEditName(u.fullName);
    setEditPhone(u.phone);
    setEditRoles([...u.roles]);
    setEditActive(u.isActive);
    setResetPwd('');
  };

  const handleUpdate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    const res = updateStaffUser(editUser.id, {
      fullName: editName,
      phone: editPhone,
      roles: editRoles,
      isActive: editActive,
    });
    if (!res.ok) {
      toast.error(res.message);
      return;
    }
    toast.success(res.message);
    closeEditModal();
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#14281D]">Équipe & contrôle d’accès</h2>
          <p className="text-xs text-[#5F7367] mt-0.5">
            Chaque compte est personnel. Un employé peut cumuler plusieurs rôles (droits = union des rôles).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateOpen(true);
            onSubPathChange?.(['nouveau-compte']);
          }}
          className="min-h-[44px] px-4 py-2.5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
        >
          <UserPlus className="w-4 h-4" />
          <span>Créer un compte employé</span>
        </button>
      </div>

      {/* Role Reference Legend */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        {ALL_ROLES.map((r) => (
          <div key={r} className="bg-white rounded-[12px] border border-[#E2E8DF] p-3.5">
            <div className="text-xs font-bold text-[#0E5A33]">{ROLE_LABELS[r]}</div>
            <p className="text-[11px] text-[#5F7367] mt-1 leading-relaxed">{ROLE_DESCRIPTIONS[r]}</p>
          </div>
        ))}
      </div>

      {/* Staff Table */}
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8DF] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#5F7367] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Rechercher par nom, identifiant, e-mail ou rôle…"
              className="w-full min-h-[38px] pl-9 pr-3 rounded-[8px] border border-[#E2E8DF] text-xs"
            />
          </div>
          <span className="text-xs font-mono text-[#5F7367]">
            {filteredUsers.length} / {state.users.length} compte(s)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                <th className="py-3 px-4">Collaborateur</th>
                <th className="py-3 px-4">Identifiant & e-mail</th>
                <th className="py-3 px-4">Rôles attribués</th>
                <th className="py-3 px-4">Dernière connexion</th>
                <th className="py-3 px-4">Statut</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8DF] text-sm">
              {filteredUsers.map((u) => (
                <tr key={u.id} className="hover:bg-[#F5F7F3]/50">
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-[#14281D]">{u.fullName}</div>
                    <div className="text-xs text-[#5F7367]">{u.phone || '—'}</div>
                  </td>
                  <td className="py-3.5 px-4 text-xs">
                    <div className="font-mono text-[#14281D]">{u.email}</div>
                    <div className="text-[#5F7367]">@{u.username}</div>
                  </td>
                  <td className="py-3.5 px-4 text-xs font-medium text-[#0E5A33]">
                    {u.roles.map((r) => ROLE_LABELS[r]).join(' · ')}
                  </td>
                  <td className="py-3.5 px-4 text-xs text-[#5F7367] tabular-nums">
                    {formatDateTime(u.lastSignInAt, tz)}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusText label={u.isActive ? 'Actif' : 'Désactivé'} tone={u.isActive ? 'success' : 'danger'} />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(u)}
                      className="px-3 py-1.5 rounded-[8px] border border-[#E2E8DF] hover:bg-[#F5F7F3] text-xs font-semibold text-[#14281D] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Modifier</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#5F7367]">
                    Aucun collaborateur ne correspond à cette recherche.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE USER MODAL */}
      <Modal
        open={createOpen}
        onClose={closeCreateModal}
        title="Nouveau compte employé"
        subtitle="Mot de passe initial de 10 caractères minimum."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nu-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                Nom complet *
              </label>
              <input
                id="nu-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="nu-user" className="block text-xs font-semibold text-[#14281D] mb-1">
                Identifiant *
              </label>
              <input
                id="nu-user"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="nu-email" className="block text-xs font-semibold text-[#14281D] mb-1">
                E-mail professionnel *
              </label>
              <input
                id="nu-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
            <div>
              <label htmlFor="nu-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                Téléphone
              </label>
              <input
                id="nu-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="nu-pwd" className="block text-xs font-semibold text-[#14281D] mb-1">
              Mot de passe initial (min. 10 caractères) *
            </label>
            <input
              id="nu-pwd"
              type="text"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] font-mono text-sm"
            />
          </div>

          <div>
            <span className="block text-xs font-semibold text-[#14281D] mb-2">
              Rôles cumulables *
            </span>
            <div className="space-y-2">
              {ALL_ROLES.map((r) => (
                <label
                  key={r}
                  className="flex items-start gap-2.5 p-2.5 rounded-[10px] border border-[#E2E8DF] hover:bg-[#F5F7F3] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={roles.includes(r)}
                    onChange={() => toggleRole(roles, r, setRoles)}
                    className="mt-0.5 w-4 h-4 accent-[#0E5A33]"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-[#14281D]">{ROLE_LABELS[r]}</div>
                    <div className="text-[#5F7367]">{ROLE_DESCRIPTIONS[r]}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeCreateModal}
              className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
            >
              {creating ? 'Création…' : 'Créer le compte'}
            </button>
          </div>
        </form>
      </Modal>

      {/* EDIT USER MODAL */}
      <Modal
        open={Boolean(editUser)}
        onClose={closeEditModal}
        title={`Modifier ${editUser?.fullName ?? ''}`}
        maxWidthClass="max-w-lg"
      >
        {editUser && (
          <form onSubmit={handleUpdate} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="eu-name" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Nom complet
                </label>
                <input
                  id="eu-name"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
              <div>
                <label htmlFor="eu-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
                  Téléphone
                </label>
                <input
                  id="eu-phone"
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#14281D]">Rôles</span>
              {ALL_ROLES.map((r) => (
                <label
                  key={r}
                  className="flex items-center gap-2.5 p-2 rounded-[8px] border border-[#E2E8DF] text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={editRoles.includes(r)}
                    onChange={() => toggleRole(editRoles, r, setEditRoles)}
                    className="w-4 h-4 accent-[#0E5A33]"
                  />
                  <span className="font-semibold text-[#14281D]">{ROLE_LABELS[r]}</span>
                </label>
              ))}
            </div>

            <label className="flex items-center gap-2.5 text-sm font-medium text-[#14281D] cursor-pointer">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
                className="w-4 h-4 accent-[#0E5A33]"
              />
              <span>Compte actif (autorisé à se connecter)</span>
            </label>

            {/* Admin Password Reset (Cahier des charges 3.1) */}
            <div className="p-3.5 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF] space-y-2">
              <label htmlFor="eu-reset-pwd" className="block text-xs font-semibold text-[#14281D]">
                Réinitialiser le mot de passe (optionnel, min. 10 caractères)
              </label>
              <div className="flex gap-2">
                <input
                  id="eu-reset-pwd"
                  type="text"
                  value={resetPwd}
                  onChange={(e) => setResetPwd(e.target.value)}
                  placeholder="Nouveau mot de passe temporaire…"
                  className="flex-1 min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={resetPwd.length < 10 || resettingPwd}
                  onClick={async () => {
                    setResettingPwd(true);
                    try {
                      const res = await resetStaffPassword(editUser.id, resetPwd);
                      if (!res.ok) toast.error(res.message);
                      else {
                        toast.success(res.message);
                        setResetPwd('');
                      }
                    } finally {
                      setResettingPwd(false);
                    }
                  }}
                  className="min-h-[38px] px-3 rounded-[8px] border border-[#0E5A33] text-[#0E5A33] hover:bg-[#E8F5E0] disabled:opacity-40 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {resettingPwd ? 'Chiffrement…' : 'Réinitialiser'}
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeEditModal}
                className="min-h-[42px] px-4 rounded-[10px] border border-[#E2E8DF] text-sm font-semibold text-[#5F7367] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] text-white text-sm font-semibold cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function ProfileView() {
  const { currentUser, updateOwnProfile } = useParkStore();
  const [fullName, setFullName] = useState(currentUser?.fullName ?? '');
  const [phone, setPhone] = useState(currentUser?.phone ?? '');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (currentUser) {
      setFullName(currentUser.fullName);
      setPhone(currentUser.phone);
    }
  }, [currentUser?.id, currentUser?.fullName, currentUser?.phone]);

  if (!currentUser) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateOwnProfile(fullName, phone, newPassword || undefined);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(res.message);
      setNewPassword('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl bg-white rounded-[12px] border border-[#E2E8DF] p-6 space-y-6">
      <div className="flex items-center gap-4 pb-5 border-b border-[#E2E8DF]">
        <div className="w-14 h-14 rounded-full bg-[#0E5A33] text-white font-bold text-lg flex items-center justify-center">
          {currentUser.fullName
            .split(' ')
            .map((p) => p[0])
            .slice(0, 2)
            .join('')
            .toUpperCase()}
        </div>
        <div>
          <h2 className="text-lg font-bold text-[#14281D]">{currentUser.fullName}</h2>
          <div className="text-xs text-[#5F7367]">{currentUser.email} · @{currentUser.username}</div>
          <div className="text-xs font-semibold text-[#0E5A33] mt-1 inline-flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5" />
            <span>{currentUser.roles.map((r) => ROLE_LABELS[r]).join(' · ')}</span>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div>
          <label htmlFor="prof-name" className="block text-xs font-semibold text-[#14281D] mb-1">
            Nom complet
          </label>
          <input
            id="prof-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
          />
        </div>
        <div>
          <label htmlFor="prof-phone" className="block text-xs font-semibold text-[#14281D] mb-1">
            Téléphone
          </label>
          <input
            id="prof-phone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
          />
        </div>
        <div>
          <label htmlFor="prof-pwd" className="block text-xs font-semibold text-[#14281D] mb-1">
            Nouveau mot de passe (optionnel, min. 10 caractères)
          </label>
          <input
            id="prof-pwd"
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Laisser vide pour conserver l’actuel"
            className="w-full min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm"
          />
        </div>
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 rounded-[10px] bg-[#0E5A33] hover:bg-[#0A3F25] disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
          >
            {saving ? 'Enregistrement…' : 'Mettre à jour mon profil'}
          </button>
        </div>
      </form>
    </div>
  );
}
