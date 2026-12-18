-- Semantic Triangles — Initial Supabase / Postgres Schema
-- Run this once in Supabase Dashboard -> SQL Editor (or via `supabase db push`).

-- ============================================================================
-- 1. User Profiles (wired to Supabase Auth `auth.users` for future login)
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Automatically provision a profile row whenever a user signs up via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================================
-- 2. Daily Puzzles Bank (seeded from lib/embeddings/daily-puzzles.json)
-- ============================================================================
create table if not exists public.puzzles (
  id text primary key,
  day_number integer not null unique check (day_number >= 1),
  publish_date date not null unique,
  title text not null,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  prompts text[] not null check (array_length(prompts, 1) = 3),
  opt_r1 numeric(5, 1),
  best_max_d numeric(6, 4),
  bridges integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_puzzles_publish_date on public.puzzles (publish_date desc);

alter table public.puzzles enable row level security;

-- Anon/authenticated clients may only read puzzles that have already published
-- (server routes with the service role key can read all rows when needed).
drop policy if exists "Published puzzles are publicly readable" on public.puzzles;
create policy "Published puzzles are publicly readable"
  on public.puzzles for select
  using (publish_date <= current_date);

-- ============================================================================
-- 3. Precomputed 3-Round Optimal Lines (SERVER-ONLY — no public SELECT policy)
-- ============================================================================
create table if not exists public.puzzle_solutions (
  puzzle_id text not null references public.puzzles(id) on delete cascade,
  model_id text not null,
  scoring_key text not null,
  total_score integer not null,
  exact_total_score numeric(6, 2) not null,
  rounds jsonb not null,
  generated_at timestamptz not null default now(),
  primary key (puzzle_id, model_id, scoring_key)
);

alter table public.puzzle_solutions enable row level security;
-- Intentionally NO select policy for anon/authenticated roles so players
-- cannot fetch optimal solutions pre-game with the public browser key.

-- ============================================================================
-- 4. Completed 3-Round Game Submissions (anonymous OR authenticated users)
-- ============================================================================
create table if not exists public.game_submissions (
  id uuid primary key default gen_random_uuid(),
  puzzle_id text references public.puzzles(id) on delete set null,
  day_number integer,
  user_id uuid references auth.users(id) on delete set null,
  anon_session_id text,
  model_id text not null,
  scoring_key text not null,
  seed_prompts text[] not null check (array_length(seed_prompts, 1) = 3),
  total_score integer not null,
  round_scores integer[] not null check (array_length(round_scores, 1) = 3),
  rounds jsonb not null,
  best_possible_score integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_submissions_puzzle_created
  on public.game_submissions (puzzle_id, created_at desc);
create index if not exists idx_submissions_puzzle_score
  on public.game_submissions (puzzle_id, total_score desc);
create index if not exists idx_submissions_user_created
  on public.game_submissions (user_id, created_at desc)
  where user_id is not null;
create index if not exists idx_submissions_anon_created
  on public.game_submissions (anon_session_id, created_at desc)
  where anon_session_id is not null;

alter table public.game_submissions enable row level security;

-- Signed-in users can read their own submission history.
-- Writes happen exclusively through our Next.js server routes (service role)
-- after server-side score verification so scores cannot be spoofed.
drop policy if exists "Users can view their own game submissions" on public.game_submissions;
create policy "Users can view their own game submissions"
  on public.game_submissions for select
  using (auth.uid() = user_id);

-- ============================================================================
-- 5. Individual Guess Telemetry (replaces/mirrors local playtest-log.jsonl)
-- ============================================================================
create table if not exists public.guess_events (
  id bigint generated always as identity primary key,
  puzzle_id text,
  user_id uuid references auth.users(id) on delete set null,
  anon_session_id text,
  model_id text not null,
  slot_index smallint,
  prompts text[] not null,
  guess text not null,
  valid boolean not null,
  issue_code text,
  closeness numeric(6, 4),
  tier text,
  metrics jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_guess_events_created
  on public.guess_events (created_at desc);
create index if not exists idx_guess_events_puzzle
  on public.guess_events (puzzle_id, created_at desc)
  where puzzle_id is not null;

alter table public.guess_events enable row level security;
-- Server-only writes & analytics reads via service role.

-- ============================================================================
-- 6. Aggregate Stats View (for future score distributions / leaderboards)
-- ============================================================================
create or replace view public.puzzle_stats
with (security_invoker = false)
as
select
  puzzle_id,
  count(*)::integer as plays,
  round(avg(total_score)::numeric, 1) as avg_score,
  percentile_cont(0.5) within group (order by total_score)::integer as median_score,
  max(total_score) as max_score
from public.game_submissions
where puzzle_id is not null
group by puzzle_id;

grant select on public.puzzle_stats to anon, authenticated;

-- Prompt PostgREST to reload its schema cache immediately after migration
notify pgrst, 'reload schema';
