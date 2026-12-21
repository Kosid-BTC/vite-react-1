import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { signOut } from './login/actions';

export default async function IndexPage() {
  const supabase = await createSupabaseServerClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) redirect('/login');

  // Selection must be explicit, even when the user has only one membership.
  const { data: memberships, error: membershipError } = await supabase
    .from('workspace_members')
    .select('workspace_id')
    .eq('user_id', user.id);
  if (membershipError) throw membershipError;

  const workspaceIds = [...new Set((memberships ?? []).map((member) => member.workspace_id))];
  const { data: workspaces, error } = workspaceIds.length
    ? await supabase.from('workspaces').select('slug,name').in('id', workspaceIds).order('name')
    : { data: [], error: null };
  if (error) throw error;
  const choices = (workspaces ?? []).filter((workspace) => typeof workspace.slug === 'string' && workspace.slug.length > 0);

  return (
    <main className="shell" style={{ maxWidth: 720, paddingTop: 72 }}>
      <section className="card stack">
        <p className="eyebrow">CEO AI Thailand · Marketing OS</p>
        <h1>เลือก Workspace</h1>
        {choices.length ? (
          <nav className="stack" aria-label="เลือก Workspace">
            {choices.map((workspace) => (
              <Link key={workspace.slug} href={`/${encodeURIComponent(workspace.slug)}/home`}>{workspace.name}</Link>
            ))}
          </nav>
        ) : (
          <p className="muted">บัญชีนี้เข้าสู่ระบบแล้ว แต่ยังไม่ได้รับสิทธิ์ใน Workspace ใด</p>
        )}
        <form action={signOut}>
          <button type="submit" className="secondary">ออกจากระบบ</button>
        </form>
      </section>
    </main>
  );
}
