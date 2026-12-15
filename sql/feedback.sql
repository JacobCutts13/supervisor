-- Apply before deploying submit_feedback. No raw feedback is sent to GitHub.
create table if not exists feedback (
 id uuid primary key,
 user_id text not null,
 request_id uuid not null,
 comment text not null check (length(comment) between 1 and 5000),
 reason text not null check (reason in ('BUG_REPORT','FEATURE_REQUEST','FRICTION')),
 tool_name text check (tool_name ~ '^[A-Za-z0-9_.-]{1,200}$'),
 module_id uuid,
 created_at timestamptz not null default now(),
 proposal jsonb,
 publication_state text not null default 'untriaged' check (publication_state in ('untriaged','prepared','publishing','published')),
 issue_url text,
 unique(user_id,request_id)
);
create index if not exists feedback_user_created on feedback(user_id,created_at);
