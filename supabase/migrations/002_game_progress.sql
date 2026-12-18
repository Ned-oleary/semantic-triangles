-- Tupple — In-progress & completed per-puzzle game state persistence
-- Stores compact word-level state so players cannot bypass bad guesses by
-- refreshing or navigating away, and signed-in players resume across devices.

create table if not exists public.game_progress (
  owner_key text not null,
  puzzle_id text not null references public.puzzles(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  anon_session_id text,
  model_id text not null default 'numberbatch',
  attempt_id uuid,
  completed_rounds jsonb not null default '[]'::jsonb,
  current_guesses text[] not null default '{}'::text[],
  status text not null default 'in_progress' check (status in ('in_progress', 'review', 'complete')),
  updated_at timestamptz not null default now(),
  primary key (owner_key, puzzle_id)
);

create index if not exists idx_game_progress_user
  on public.game_progress (user_id)
  where user_id is not null;

create index if not exists idx_game_progress_anon
  on public.game_progress (anon_session_id)
  where anon_session_id is not null;

alter table public.game_progress enable row level security;

drop policy if exists "Users can view their own game progress" on public.game_progress;
create policy "Users can view their own game progress"
  on public.game_progress for select
  using (auth.uid() = user_id);

notify pgrst, 'reload schema';
