#!/usr/bin/env python3
"""Materialize a pinned migration stream from Git objects into a fresh local stack."""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess

if not __debug__:
    raise RuntimeError("Python optimized mode disables mandatory assertions")

p = argparse.ArgumentParser()
p.add_argument('--sha', required=True)
p.add_argument('--stream', choices=['marketing', 'tis'], required=True)
p.add_argument('--destination', type=pathlib.Path, required=True)
args = p.parse_args()

def git(*parts):
    return subprocess.check_output(['git', *parts])

root = pathlib.Path(git('rev-parse', '--show-toplevel').decode().strip())
assert re.fullmatch(r'[0-9a-f]{40}', args.sha), 'full Git SHA required'
assert git('rev-parse', 'HEAD').decode().strip() == args.sha, 'HEAD != exact requested SHA'
assert not git('status', '--porcelain', '--untracked-files=no'), 'tracked checkout is dirty'
manifest_path = 'apps/marketing-os/config/pg17-replay-streams.json'
manifest = json.loads(git('show', f'{args.sha}:{manifest_path}'))
source = manifest['source_sha']
assert re.fullmatch('[0-9a-f]{40}', source), 'invalid source SHA'
subprocess.run(['git', 'merge-base', '--is-ancestor', source, args.sha], check=True)
entries = manifest['migrations']
assert len(entries) == 71
additions = manifest['candidate_additions']
assert len(additions) == 1 and additions[0]['file'] == '20261222003700_list_members_authorization_sqlstate.sql' and additions[0]['stream'] == 'marketing'
assert not {e['file'] for e in entries}.intersection(e['file'] for e in additions)
assert len({e['file'] for e in entries}) == len(entries)
expected_tis = {'0016_tis_automate.sql', '0017_tis_rls_fixes.sql', '0018_tis_write_policies_and_seed.sql'}
assert {e['file'] for e in entries if e['stream'] == 'tis'} == expected_tis
assert all(e['stream'] in ('marketing', 'tis') for e in entries)
prefix = 'supabase/migrations/'
def names_at(sha):
    return set(git('ls-tree', '-r', '--name-only', sha, '--', prefix).decode().splitlines())
assert names_at(source) == {prefix + e['file'] for e in entries}, 'original migration list drift'
assert names_at(args.sha) == {prefix + e['file'] for e in entries + additions}, 'candidate migration list drift'
dest = args.destination.resolve()
assert root not in dest.parents and dest != root, 'stage outside repository only'
assert not dest.exists(), 'destination must be new'
selected = []
for e in sorted(entries + additions, key=lambda e: e['file']):
    filename = e['file']
    assert re.fullmatch(r'\d{4,14}_[A-Za-z0-9_]+\.sql', filename), filename
    path = prefix + filename
    for ref in ((source, args.sha) if e in entries else (args.sha,)):
        assert git('rev-parse', f'{ref}:{path}').decode().strip() == e['blob'], f'blob drift: {path}'
    data = git('show', f'{args.sha}:{path}')
    if e['stream'] == args.stream:
        selected.append((filename, data, hashlib.sha256(data).hexdigest()))
assert len(selected) == (69 if args.stream == 'marketing' else 3)
sql_dir = dest / 'supabase' / 'migrations'
sql_dir.mkdir(parents=True, exist_ok=False)
project = f'ceo-pg17-{args.stream}'
(dest / 'supabase' / 'config.toml').write_text(
    f'project_id = "{project}"\n\n[db]\nmajor_version = 17\n\n[db.seed]\nenabled = false\n',
    encoding='utf-8')
for filename, data, _ in selected:
    (sql_dir / filename).write_bytes(data)
print(json.dumps({'exact_candidate_sha': args.sha, 'source_sha': source, 'stream': args.stream,
    'migration_count': len(selected), 'sha256': {n: h for n, _, h in selected},
    'remote_config_copied': False, 'hosted_parity': 'UNVERIFIED'}, indent=2))
