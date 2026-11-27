import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Ban,
  RefreshCw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_MAP: Record<Tone, string> = {
  success: 'text-[#16A34A]',
  warning: 'text-[#B45309]',
  danger: 'text-[#DC2626]',
  info: 'text-[#1D4ED8]',
  neutral: 'text-[#5F7367]',
};

const ICON_MAP: Record<Tone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  warning: Clock,
  danger: Ban,
  info: UserCheck,
  neutral: AlertCircle,
};

export function StatusText({
  label,
  tone,
  icon: CustomIcon,
}: {
  label: string;
  tone: Tone;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  const Icon = CustomIcon ?? ICON_MAP[tone];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${TONE_MAP[tone]}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function VisitStatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'en_cours':
      return <StatusText label="Présent" tone="success" />;
    case 'terminee':
      return <StatusText label="Sortie validée" tone="neutral" />;
    case 'annulee':
      return <StatusText label="Annulée" tone="danger" />;
    default:
      return <StatusText label={status} tone="neutral" />;
  }
}

export function ReservationStatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'en_attente':
      return <StatusText label="En attente" tone="warning" />;
    case 'confirmee':
      return <StatusText label="Confirmée" tone="info" />;
    case 'arrivee_enregistree':
      return <StatusText label="Arrivée enregistrée" tone="success" />;
    case 'terminee':
      return <StatusText label="Terminée" tone="neutral" />;
    case 'annulee':
      return <StatusText label="Annulée" tone="danger" />;
    case 'non_honoree':
      return <StatusText label="Non honorée" tone="danger" icon={ShieldAlert} />;
    default:
      return <StatusText label={status} tone="neutral" />;
  }
}

export function TicketStatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'valide':
      return <StatusText label="Valide" tone="success" />;
    case 'utilise':
      return <StatusText label="Utilisé" tone="info" />;
    case 'annule':
      return <StatusText label="Annulé" tone="danger" />;
    case 'expire':
      return <StatusText label="Expiré" tone="warning" />;
    default:
      return <StatusText label={status} tone="neutral" />;
  }
}

export function PaymentStatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'valide':
      return <StatusText label="Validé" tone="success" />;
    case 'en_attente_autorisation':
      return <StatusText label="En attente d’autorisation" tone="warning" />;
    case 'rejete':
      return <StatusText label="Refusé" tone="danger" />;
    default:
      return <StatusText label={status} tone="neutral" />;
  }
}

export function SyncStatusLabel({ status }: { status: string }) {
  switch (status) {
    case 'pending':
      return <StatusText label="En attente" tone="warning" icon={RefreshCw} />;
    case 'done':
      return <StatusText label="Synchronisé" tone="success" />;
    case 'conflict':
      return <StatusText label="Conflit" tone="danger" icon={ShieldAlert} />;
    case 'abandoned':
      return <StatusText label="Abandonné" tone="neutral" />;
    default:
      return <StatusText label={status} tone="neutral" />;
  }
}
