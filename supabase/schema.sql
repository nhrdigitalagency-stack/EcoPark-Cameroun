-- EcoPark Cameroun — Schéma PostgreSQL Supabase (Projet qxjqhtdzysekfpijpcpf)
-- Exécuter dans Supabase -> SQL Editor -> New query

create extension if not exists "pgcrypto";

-- 1. Compteurs atomiques de références (VIS-, RES-, TKT-, PAY-, REC-, CAI-, CLI-)
create table if not exists public.ref_counters (
  prefix text not null,
  year integer not null,
  last_value integer not null default 0,
  primary key (prefix, year)
);

create or replace function public.next_ecopark_ref(p_prefix text)
returns text
language plpgsql
security definer
as $$
declare
  v_year integer := extract(year from now() at time zone 'Africa/Douala');
  v_val integer;
begin
  insert into public.ref_counters (prefix, year, last_value)
  values (upper(p_prefix), v_year, 1)
  on conflict (prefix, year)
  do update set last_value = public.ref_counters.last_value + 1
  returning last_value into v_val;

  return upper(p_prefix) || '-' || v_year::text || '-' || lpad(v_val::text, 5, '0');
end;
$$;

-- 2. Profils employés & rôles cumulables
create table if not exists public.staff_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  full_name text not null,
  email text unique not null,
  phone text default '',
  roles text[] not null default array['reception']::text[],
  is_active boolean not null default true,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Paramètres du parc
create table if not exists public.park_settings (
  id text primary key default 'default',
  park_name text not null default 'EcoPark Cameroun',
  address text not null default '',
  phone text not null default '',
  email text not null default '',
  currency text not null default 'FCFA',
  currency_code text not null default 'XAF',
  timezone text not null default 'Africa/Douala',
  max_capacity integer not null default 250,
  opening_hours text not null default 'Lundi – Dimanche : 08:00 – 18:00',
  allow_reentry boolean not null default false,
  session_timeout_minutes integer not null default 30,
  cash_variance_threshold integer not null default 5000,
  active_payment_methods text[] not null default array['especes','mobile_money','carte','virement']::text[],
  receipt_footer text not null default '',
  data_retention_months integer not null default 24,
  updated_at timestamptz not null default now()
);

-- 4. Catalogue des prestations & historique tarifaire (R10)
create table if not exists public.services (
  id text primary key,
  code text unique not null,
  name text not null,
  description text default '',
  category text not null,
  unit_price integer not null check (unit_price >= 0),
  counts_for_presence boolean not null default false,
  capacity_per_day integer,
  capacity_per_slot integer,
  requires_reservation boolean not null default false,
  conditions text default '',
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.service_price_history (
  id uuid primary key default gen_random_uuid(),
  service_id text not null references public.services(id),
  service_name text not null,
  old_price integer not null,
  new_price integer not null,
  changed_by text not null,
  changed_by_name text not null,
  reason text not null,
  changed_at timestamptz not null default now()
);

-- 5. Clients, Réservations, Visites & Mouvements immuables
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  full_name text not null,
  phone text default '',
  email text default '',
  organization text default '',
  anonymized_at timestamptz,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  customer_id uuid references public.customers(id),
  customer_name text not null,
  customer_phone text not null,
  customer_email text default '',
  reservation_date date not null,
  time_slot text not null,
  persons integer not null check (persons > 0),
  status text not null check (status in ('en_attente','confirmee','arrivee_enregistree','terminee','annulee','non_honoree')),
  source text not null default 'accueil' check (source in ('accueil','en_ligne')),
  items jsonb not null default '[]'::jsonb,
  subtotal_amount integer not null default 0,
  discount_type text not null default 'aucune',
  discount_amount integer not null default 0,
  discount_reason text default '',
  expected_amount integer not null default 0,
  deposit_expected integer not null default 0,
  notes text default '',
  cancel_reason text default '',
  linked_visit_id uuid,
  client_op_id uuid unique,
  created_by text not null,
  created_by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  customer_id uuid references public.customers(id),
  customer_name text not null,
  customer_phone text default '',
  reservation_id uuid references public.reservations(id),
  visit_type text not null check (visit_type in ('individuel','famille','groupe')),
  persons_declared integer not null check (persons_declared > 0),
  status text not null check (status in ('en_cours','terminee','annulee')),
  items jsonb not null default '[]'::jsonb,
  subtotal_amount integer not null default 0,
  discount_type text not null default 'aucune',
  discount_amount integer not null default 0,
  discount_reason text default '',
  expected_amount integer not null default 0,
  entered_at timestamptz not null default now(),
  exited_at timestamptz,
  handled_by text not null,
  handled_by_name text not null,
  notes text default '',
  client_op_id uuid unique
);

create table if not exists public.visit_movements (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.visits(id),
  type text not null check (type in ('entree','sortie','correction')),
  persons integer not null,
  delta_present integer not null,
  occurred_at timestamptz not null default now(),
  agent_id text not null,
  agent_name text not null,
  ticket_id uuid,
  reason text default '',
  client_op_id uuid unique
);

-- 6. Billetterie QR opaque
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  qr_token text unique not null,
  visit_id uuid references public.visits(id),
  reservation_id uuid references public.reservations(id),
  service_id text,
  service_name text not null,
  holder_label text not null,
  valid_date date not null,
  persons integer not null check (persons > 0),
  persons_used integer not null default 0,
  max_entries integer not null default 1,
  entries_used integer not null default 0,
  status text not null check (status in ('valide','utilise','annule','expire')),
  issued_by text not null,
  issued_by_name text not null,
  issued_at timestamptz not null default now(),
  print_count integer not null default 0,
  cancel_reason text default ''
);

-- 7. Sessions de caisse & Paiements immuables (R6, R7, R8, R12)
create table if not exists public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  agent_id text not null,
  agent_name text not null,
  opened_at timestamptz not null default now(),
  opening_float integer not null default 0,
  closed_at timestamptz,
  expected_cash integer,
  counted_cash integer,
  variance integer,
  variance_reason text default '',
  status text not null check (status in ('ouverte','cloturee')),
  approved_by text
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  receipt_ref text unique not null,
  reservation_id uuid references public.reservations(id),
  visit_id uuid references public.visits(id),
  service_id text,
  linked_label text not null,
  cash_session_id uuid references public.cash_sessions(id),
  kind text not null check (kind in ('encaissement','remboursement','annulation')),
  purpose text not null check (purpose in ('acompte','solde','paiement_complet','autre')),
  method text not null check (method in ('especes','mobile_money','carte','virement','autre')),
  amount integer not null check (amount > 0),
  currency text not null default 'FCFA',
  provider_reference text default '',
  status text not null check (status in ('valide','en_attente_autorisation','rejete')),
  reverses_payment_id uuid references public.payments(id),
  reason text default '',
  agent_id text not null,
  agent_name text not null,
  requested_by text,
  approved_by text,
  approved_at timestamptz,
  paid_at timestamptz not null default now(),
  client_op_id uuid unique
);

-- 8. Instantané global & Journal d'audit immuable + Archives R2
create table if not exists public.park_snapshots (
  id text primary key default 'primary',
  payload jsonb not null,
  updated_by text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  user_id text not null,
  user_name text not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  reason text default '',
  result text not null check (result in ('succes','refuse','erreur')),
  details text not null
);

create table if not exists public.stored_documents (
  id uuid primary key default gen_random_uuid(),
  object_key text unique not null,
  doc_type text not null,
  entity_ref text not null,
  content_type text not null,
  size_bytes integer not null default 0,
  uploaded_by text not null,
  created_at timestamptz not null default now()
);

-- 9. Sécurité Row Level Security (RLS)
alter table public.staff_profiles enable row level security;
alter table public.park_settings enable row level security;
alter table public.services enable row level security;
alter table public.reservations enable row level security;
alter table public.visits enable row level security;
alter table public.visit_movements enable row level security;
alter table public.tickets enable row level security;
alter table public.payments enable row level security;
alter table public.audit_logs enable row level security;
alter table public.park_snapshots enable row level security;

-- Lecture publique contrôlée des paramètres de base et prestations actives (pour le portail public)
create policy "Public read active services" on public.services
  for select using (is_active = true);

-- Les employés authentifiés actifs accèdent aux tables opérationnelles (les mutations sensibles passent par l'API serveur / rôles)
create policy "Authenticated staff read snapshots" on public.park_snapshots
  for select to authenticated using (true);

create policy "No delete on payments" on public.payments
  for delete using (false);

create policy "No delete on audit_logs" on public.audit_logs
  for delete using (false);

create policy "No delete on visit_movements" on public.visit_movements
  for delete using (false);
