/*
# Create people table (single-tenant, no auth)

1. New Tables
- `people`
- `id` (uuid, primary key)
- `full_name` (text, not null) — registrant's full name
- `id_number` (text, not null) — student/staff ID or employee number
- `role` (text, not null) — "Student" or "Staff"
- `created_at` (timestamptz, default now())
2. Security
- Enable RLS on `people`.
- Allow anon + authenticated CRUD because the registration form is intentionally public (no sign-in).
*/

CREATE TABLE IF NOT EXISTS people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  id_number text NOT NULL,
  role text NOT NULL CHECK (role IN ('Student', 'Staff')),
  created_at timestamptz DEFAULT now()
);

ALTER TABLE people ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_people" ON people;
CREATE POLICY "anon_select_people" ON people FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_people" ON people;
CREATE POLICY "anon_insert_people" ON people FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_people" ON people;
CREATE POLICY "anon_update_people" ON people FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_people" ON people;
CREATE POLICY "anon_delete_people" ON people FOR DELETE
  TO anon, authenticated USING (true);
