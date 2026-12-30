-- ExamFlow Supabase PostgreSQL Schema & Storage Setup
-- Run this in Supabase Dashboard -> SQL Editor for project: dekbhqgmshsxroxyunec

create table if not exists public.app_users (
  id text primary key,
  name text not null,
  email text not null,
  roll_number text not null default '',
  role text not null check (role in ('teacher', 'student')),
  password_hash text not null,
  created_at timestamptz not null default now()
);

create unique index if not exists app_users_email_lower_uidx
  on public.app_users (lower(email));

create table if not exists public.exams (
  id text primary key,
  title text not null,
  description text not null default '',
  duration_minutes integer not null default 30 check (duration_minutes >= 1),
  positive_mark numeric(8, 2) not null default 1,
  negative_mark numeric(8, 2) not null default 0 check (negative_mark >= 0),
  options_count integer not null default 4 check (options_count between 2 and 5),
  paper_scan_mode text not null default 'BOTH' check (paper_scan_mode in ('STANDARD_OMR', 'CUSTOM_PAPER', 'BOTH')),
  allow_in_app boolean not null default true,
  question_paper_path text,
  questions_json jsonb not null default '[]'::jsonb,
  created_by_user_id text,
  created_at timestamptz not null default now()
);

create index if not exists exams_created_at_idx
  on public.exams (created_at desc);

create index if not exists exams_created_by_user_id_idx
  on public.exams (created_by_user_id);

create table if not exists public.submissions (
  id text primary key,
  exam_id text not null references public.exams(id) on delete cascade,
  user_id text,
  student_name text not null,
  student_roll text not null default '',
  mode text not null check (mode in ('IN_APP', 'OMR_SCAN', 'CUSTOM_PAPER_SCAN')),
  status text not null check (status in ('pending_review', 'finalized')),
  answers_json jsonb not null default '{}'::jsonb,
  detections_json jsonb,
  scan_image_paths_json jsonb not null default '[]'::jsonb,
  annotated_image_path text,
  score numeric(10, 2) not null default 0,
  max_score numeric(10, 2) not null default 0,
  correct_count integer not null default 0,
  wrong_count integer not null default 0,
  blank_count integer not null default 0,
  created_at timestamptz not null default now(),
  finalized_at timestamptz
);

create index if not exists submissions_exam_id_idx
  on public.submissions (exam_id);

create index if not exists submissions_user_id_idx
  on public.submissions (user_id);

create index if not exists submissions_created_at_idx
  on public.submissions (created_at desc);

-- Enable RLS on every table in public and lock down direct public REST API access.
-- The Node.js backend interacts via SUPABASE_SERVICE_ROLE_KEY so password hashes
-- and exam answer keys are never exposed via anon/authenticated PostgREST endpoints.
alter table public.app_users enable row level security;
alter table public.exams enable row level security;
alter table public.submissions enable row level security;

revoke all on public.app_users, public.exams, public.submissions from anon, authenticated;

-- Private storage bucket for question papers, student paper photos, and annotated OMR scans
insert into storage.buckets (id, name, public)
values ('exam-files', 'exam-files', false)
on conflict (id) do nothing;
