BEGIN;

CREATE TABLE IF NOT EXISTS notes (
  user_id text NOT NULL,
  id uuid NOT NULL,
  module_id uuid NOT NULL,
  field text NOT NULL,
  start_offset integer NOT NULL CHECK (start_offset >= 0),
  end_offset integer NOT NULL CHECK (end_offset > start_offset),
  quote text NOT NULL CHECK (quote <> ''),
  read_through bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS notes_module ON notes (user_id, module_id);

CREATE TABLE IF NOT EXISTS note_messages (
  user_id text NOT NULL,
  note_id uuid NOT NULL,
  id uuid NOT NULL,
  position bigint GENERATED ALWAYS AS IDENTITY,
  author text NOT NULL CHECK (author IN ('user','agent')),
  body text NOT NULL CHECK (btrim(body) <> ''),
  PRIMARY KEY (user_id, note_id, id),
  UNIQUE (user_id, note_id, position),
  FOREIGN KEY (user_id, note_id) REFERENCES notes (user_id, id) ON DELETE CASCADE
);


ALTER TABLE note_messages ADD COLUMN IF NOT EXISTS seen boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS session_events (
  user_id text NOT NULL,
  session_id uuid NOT NULL,
  position bigint GENERATED ALWAYS AS IDENTITY,
  event_key text,
  payload jsonb NOT NULL,
  request_id uuid NOT NULL DEFAULT gen_random_uuid(),
  handled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, session_id, position),
  UNIQUE (user_id, session_id, event_key)
);

ALTER TABLE session_events ADD COLUMN IF NOT EXISTS action_index integer;
CREATE INDEX IF NOT EXISTS session_events_action ON session_events(user_id, session_id, action_index DESC);

CREATE INDEX IF NOT EXISTS session_events_pending_append ON session_events(user_id, session_id, position)
  WHERE NOT handled AND event_key LIKE 'append/%';

COMMIT;
