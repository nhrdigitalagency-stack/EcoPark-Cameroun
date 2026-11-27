import React from 'react';
import { Tag } from 'lucide-react';
import { formatCurrency } from '../../lib/format';
import type { DiscountType } from '../../types/ecopark';

export const DISCOUNT_TYPE_LABELS: Record<DiscountType, string> = {
  aucune: 'Aucune remise (tarif normal)',
  pourcentage: 'Remise en pourcentage (%)',
  montant_fixe: 'Remise montant fixe',
  gratuite_enfant: 'Gratuité enfant < 3 ans (100 %)',
  invite_direction: 'Invité direction / officiel (100 %)',
  partenaire: 'Tarif partenaire conventionné (%)',
};

interface DiscountSelectorProps {
  subtotal: number;
  currency: string;
  discountType: DiscountType;
  discountPercent: number;
  discountFixed: number;
  discountReason: string;
  onChangeType: (type: DiscountType) => void;
  onChangePercent: (pct: number) => void;
  onChangeFixed: (amount: number) => void;
  onChangeReason: (reason: string) => void;
  idPrefix: string;
}

export function computeDiscountPreview(
  subtotal: number,
  discountType: DiscountType,
  discountPercent: number,
  discountFixed: number
): { discountAmount: number; netTotal: number } {
  if (discountType === 'aucune') return { discountAmount: 0, netTotal: subtotal };
  if (discountType === 'gratuite_enfant' || discountType === 'invite_direction') {
    return { discountAmount: subtotal, netTotal: 0 };
  }
  if (discountType === 'pourcentage' || discountType === 'partenaire') {
    const pct = Math.max(0, Math.min(100, Math.round(discountPercent || 0)));
    const discountAmount = Math.round((subtotal * pct) / 100);
    return { discountAmount, netTotal: Math.max(0, subtotal - discountAmount) };
  }
  const discountAmount = Math.max(0, Math.min(subtotal, Math.round(discountFixed || 0)));
  return { discountAmount, netTotal: Math.max(0, subtotal - discountAmount) };
}

export function DiscountSelector({
  subtotal,
  currency,
  discountType,
  discountPercent,
  discountFixed,
  discountReason,
  onChangeType,
  onChangePercent,
  onChangeFixed,
  onChangeReason,
  idPrefix,
}: DiscountSelectorProps) {
  const { discountAmount, netTotal } = computeDiscountPreview(
    subtotal,
    discountType,
    discountPercent,
    discountFixed
  );

  return (
    <div className="p-3.5 rounded-[10px] bg-[#F5F7F3] border border-[#E2E8DF] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#14281D]">
          <Tag className="w-3.5 h-3.5 text-[#0E5A33]" aria-hidden="true" />
          <span>Remise, gratuité ou tarif spécial (tracé en audit)</span>
        </div>
        {discountAmount > 0 && (
          <span className="text-xs font-mono font-bold text-[#0E5A33] tabular-nums">
            -{formatCurrency(discountAmount, currency)}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${idPrefix}-disc-type`} className="block text-[11px] font-medium text-[#5F7367] mb-1">
            Type de tarification
          </label>
          <select
            id={`${idPrefix}-disc-type`}
            value={discountType}
            onChange={(e) => {
              const next = e.target.value as DiscountType;
              onChangeType(next);
              if (next === 'partenaire' && discountPercent === 0) onChangePercent(15);
              if (next === 'pourcentage' && discountPercent === 0) onChangePercent(10);
              if (next === 'gratuite_enfant' && !discountReason) {
                onChangeReason('Enfant de moins de 3 ans — entrée gratuite');
              }
            }}
            className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white text-xs text-[#14281D]"
          >
            {(Object.keys(DISCOUNT_TYPE_LABELS) as DiscountType[]).map((key) => (
              <option key={key} value={key}>
                {DISCOUNT_TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </div>

        {(discountType === 'pourcentage' || discountType === 'partenaire') && (
          <div>
            <label htmlFor={`${idPrefix}-disc-pct`} className="block text-[11px] font-medium text-[#5F7367] mb-1">
              Pourcentage de remise (%)
            </label>
            <input
              id={`${idPrefix}-disc-pct`}
              type="number"
              min={1}
              max={100}
              value={discountPercent}
              onChange={(e) => onChangePercent(Math.max(0, Math.min(100, parseInt(e.target.value || '0', 10))))}
              className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white text-xs font-mono tabular-nums"
            />
          </div>
        )}

        {discountType === 'montant_fixe' && (
          <div>
            <label htmlFor={`${idPrefix}-disc-fixed`} className="block text-[11px] font-medium text-[#5F7367] mb-1">
              Montant déduit ({currency})
            </label>
            <input
              id={`${idPrefix}-disc-fixed`}
              type="number"
              min={0}
              max={subtotal}
              step={500}
              value={discountFixed}
              onChange={(e) => onChangeFixed(Math.max(0, parseInt(e.target.value || '0', 10)))}
              className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white text-xs font-mono tabular-nums"
            />
          </div>
        )}
      </div>

      {discountType !== 'aucune' && (
        <div>
          <label htmlFor={`${idPrefix}-disc-reason`} className="block text-[11px] font-semibold text-[#14281D] mb-1">
            Motif obligatoire (justificatif direction / convention / gratuité) *
          </label>
          <input
            id={`${idPrefix}-disc-reason`}
            type="text"
            required
            value={discountReason}
            onChange={(e) => onChangeReason(e.target.value)}
            placeholder="Ex : Enfant < 3 ans, Invité M. le Directeur, Convention hôtel partenaire…"
            className="w-full min-h-[38px] px-3 rounded-[8px] border border-[#E2E8DF] bg-white text-xs text-[#14281D]"
          />
        </div>
      )}

      {discountType !== 'aucune' && (
        <div className="flex items-center justify-between text-xs pt-2 border-t border-[#E2E8DF] text-[#5F7367]">
          <span>Sous-total brut : {formatCurrency(subtotal, currency)}</span>
          <span>
            Net prévu :{' '}
            <strong className="font-mono text-[#0E5A33] tabular-nums">
              {formatCurrency(netTotal, currency)}
            </strong>
          </span>
        </div>
      )}
    </div>
  );
}
