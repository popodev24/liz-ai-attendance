import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const reply = (body: object) =>
  new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const { fullName, schoolId, modulesList, password } = await req.json();
  const id = String(schoolId || '').trim().toUpperCase();
  if (!fullName || !/^[A-Z0-9]+$/.test(id) || !modulesList?.length || String(password || '').length < 6) {
    return reply({ error: 'Fill in all fields. ID: letters and numbers only. Password: 6+ characters.' });
  }

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const { data: existing } = await db.from('teachers').select('teacher_id').eq('teacher_id', id).maybeSingle();
  if (existing) return reply({ error: 'This Teacher ID is already registered.' });

  const { data: auth, error: authError } = await db.auth.admin.createUser({
    email: `${id.toLowerCase()}@lizai.internal`,
    password,
    email_confirm: true,
  });
  if (authError) return reply({ error: authError.message });

  const [first, ...rest] = String(fullName).trim().split(' ');
  const { error: teacherError } = await db.from('teachers').insert({
    teacher_id: id, first_name: first, last_name: rest.join(' '), status: 'approved', user_id: auth.user.id,
  });
  if (teacherError) {
    await db.auth.admin.deleteUser(auth.user.id);
    return reply({ error: teacherError.message });
  }

  const { error: moduleError } = await db.from('teacher_modules').insert(
    modulesList.map((module_code: string) => ({ id: crypto.randomUUID(), teacher_id: id, module_code })),
  );
  if (moduleError) return reply({ error: moduleError.message });

  return reply({ ok: true });
});