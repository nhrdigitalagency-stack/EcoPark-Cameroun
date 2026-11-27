import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { StatusText } from '../../components/ui/StatusIndicator';
import { formatDateTime } from '../../lib/format';
import { useParkStore } from '../../store/ParkStoreContext';

export function AuditView() {
  const { state } = useParkStore();
  const tz = state.settings.timezone;

  const [query, setQuery] = useState('');
  const [userFilter, setUserFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.auditLogs.filter((log) => {
      if (userFilter !== 'all' && log.userId !== userFilter) return false;
      if (resultFilter !== 'all' && log.result !== resultFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q) ||
        log.userName.toLowerCase().includes(q)
      );
    });
  }, [state.auditLogs, query, userFilter, resultFilter]);

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-[12px] border border-[#E2E8DF] p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5F7367] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher par action, référence, motif ou détail…"
            className="w-full min-h-[42px] pl-10 pr-3 rounded-[10px] border border-[#E2E8DF] text-sm"
          />
        </div>
        <select
          aria-label="Filtrer par utilisateur"
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
        >
          <option value="all">Tous les utilisateurs</option>
          {state.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrer par résultat"
          value={resultFilter}
          onChange={(e) => setResultFilter(e.target.value)}
          className="min-h-[42px] px-3 rounded-[10px] border border-[#E2E8DF] text-sm bg-white"
        >
          <option value="all">Tous résultats</option>
          <option value="succes">Succès</option>
          <option value="refuse">Refusé</option>
          <option value="erreur">Erreur</option>
        </select>
      </div>

      <div className="bg-white rounded-[12px] border border-[#E2E8DF] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8DF] flex items-center justify-between text-xs text-[#5F7367]">
          <span>Journal immuable des connexions et opérations sensibles (lecture seule)</span>
          <span className="font-mono">{filtered.length} entrée(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8DF] bg-[#F5F7F3]/70 text-xs font-semibold text-[#5F7367]">
                <th className="py-3 px-4">Date / Heure</th>
                <th className="py-3 px-4">Utilisateur</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Objet</th>
                <th className="py-3 px-4">Détails & motif</th>
                <th className="py-3 px-4">Résultat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8DF] text-xs">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-[#F5F7F3]/50">
                  <td className="py-3 px-4 font-mono tabular-nums text-[#5F7367] whitespace-nowrap">
                    {formatDateTime(log.at, tz)}
                  </td>
                  <td className="py-3 px-4 font-semibold text-[#14281D] whitespace-nowrap">
                    {log.userName}
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-[#0E5A33] whitespace-nowrap">
                    {log.action}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#14281D] whitespace-nowrap">
                    {log.entityId}
                  </td>
                  <td className="py-3 px-4 text-[#14281D]">
                    <div>{log.details}</div>
                    {log.reason && (
                      <div className="text-[#B45309] mt-0.5">Motif : {log.reason}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <StatusText
                      label={log.result === 'succes' ? 'Succès' : log.result === 'refuse' ? 'Refusé' : 'Erreur'}
                      tone={log.result === 'succes' ? 'success' : 'danger'}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
