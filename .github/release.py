"""Orders Workers. A version is never routed until its actual bindings pass."""
import hashlib
import json
import sqlite3
import os
from pathlib import Path
import re
import subprocess
import sys
import time
from urllib.request import Request, urlopen

REPO = 'dymovicd123/Orders-app'
ACCOUNT = '9d068f53a06eebc4c056ba050d582133'
TARGETS = {
    'branch2': dict(worker='orders-app-branch2', db='0904a573-21ff-44d8-93b0-c9200f771702',
                    name='orders_db_branch2_mirror_20261027', bucket='orders-app-branch2-media',
                    config='3d25142e22a7c2d2d39ff20a9d31134bebbc4e11'),
    'main': dict(worker='orders-app', db='17e68a41-1d58-4a36-8a63-47c3e32443c4',
                 name='orders_db_prod', bucket=None, config='3a1ab762d6b5ffe23d8781f6c0d0e62a03236970')
}
UUID = r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def authorize(branch, env):
    require(env['GITHUB_REPOSITORY'] == REPO and env['GITHUB_REPOSITORY_ID'] == '1342748454',
            'Unexpected repository')
    require(env['GITHUB_REF'] == 'refs/heads/' + branch, 'Wrong branch or tag')
    require(re.fullmatch('[0-9a-f]{40}', env['GITHUB_SHA']), 'Invalid commit')
    if branch == 'main':
        require(env['GITHUB_EVENT_NAME'] == 'workflow_dispatch'
                and env['GITHUB_ACTOR_ID'] == '278886646'
                and env['GITHUB_ACTOR'] == env['GITHUB_TRIGGERING_ACTOR'] == 'dymovicd123'
                and env['GITHUB_RUN_ATTEMPT'] == '1'
                and env.get('APPROVED_SHA') == env['GITHUB_SHA'],
                'New owner approval for this exact main commit required')
    else:
        require(branch == 'branch2' and env['GITHUB_EVENT_NAME'] == 'push',
                'Only a branch2 push may auto-publish')


def validate_bundle(target, cfg):
    require(cfg['name'] == target['worker'] and cfg['main'] == 'index.js', 'Wrong Worker bundle')
    require(not any(cfg.get(k) for k in ('env', 'build', 'services', 'migrations', 'unsafe', 'dispatch_namespaces')),
            'Unexpected config override, service or migration')
    require(cfg['assets']['directory'] == '../client' and cfg.get('keep_vars') is True, 'Asset or variable mismatch')
    dbs = cfg['d1_databases']
    require(len(dbs) == 1 and dbs[0]['binding'] == 'DB' and dbs[0]['database_id'] == target['db']
            and dbs[0]['database_name'] == target['name']
            and not set(dbs[0]).difference({'binding','database_name','database_id','migrations_dir'}),
            'Built D1 binding does not match the environment')
    buckets = [dict(binding='CRM_MEDIA', bucket_name=target['bucket'])] if target['bucket'] else []
    require(cfg.get('r2_buckets', []) == buckets, 'Wrong R2 binding')


def validate_bindings(target, bindings):
    dbs = [b for b in bindings if b['type'] == 'd1' or b['name'] == 'DB']
    require(len(dbs) == 1 and dbs[0]['type'] == 'd1' and dbs[0]['name'] == 'DB'
            and (dbs[0].get('database_id') or dbs[0].get('id')) == target['db'],
            'Stop: live or uploaded D1 differs from expected D1')
    buckets = [(b['type'], b['name'], b.get('bucket_name')) for b in bindings
               if b['type'] == 'r2_bucket' or b['name'] == 'CRM_MEDIA']
    require(buckets == ([('r2_bucket', 'CRM_MEDIA', target['bucket'])] if target['bucket'] else []),
            'Stop: live or uploaded R2 differs from expected R2')


def get(url, token):
    req = Request(url, headers={'Authorization': 'Bearer ' + token, 'User-Agent': 'Orders-release'})
    with urlopen(req, timeout=30) as response:
        return json.load(response)


def ensure_head(branch):
    tip = get(f'https://api.github.com/repos/{REPO}/git/ref/heads/{branch}', os.environ['GH_TOKEN'])
    require(tip['object']['sha'] == os.environ['GITHUB_SHA'], 'Branch advanced. Refusing stale build')


def check_version(target, api, version):
    require(re.fullmatch(UUID, version), 'Invalid version')
    info = api('/versions/' + version)
    require(info['id'] == version, 'Unexpected Cloudflare version')
    validate_bindings(target, info['resources']['bindings'])


def current(target, api):
    versions = api('/deployments?per_page=1')['deployments'][0]['versions']
    require(len(versions) == 1 and float(versions[0]['percentage']) == 100, 'Split deployment')
    version = versions[0]['version_id']
    check_version(target, api, version)
    return version


def promote(branch, api, run, head, sleep=time.sleep):
    target = TARGETS[branch]
    head(branch)
    previous = current(target, api)
    print('Verified active bindings', target['worker'], previous, flush=True)
    result = run('upload')
    ids = re.findall(r'Worker Version ID:\s*(' + UUID + r')\b', result)
    require(len(ids) == 1 and ids[0] != previous, 'No unique fresh upload')
    new = ids[0]
    check_version(target, api, new)
    require(current(target, api) == previous, 'Active version changed while uploading')
    head(branch)
    print('Verified candidate, switching traffic to', new, flush=True)
    run('deploy', new + '@100%', '--yes')
    for _ in range(10):
        active = current(target, api)
        if active == new:
            print('Verified 100% deployment', target['worker'], new, flush=True)
            return
        require(active == previous, 'Concurrent deployment detected')
        sleep(3)
    raise RuntimeError('Promotion not confirmed. Check active version before retrying')


def ensure_crm_positions(target, execute):
    """Apply only the reviewed additive schema, resuming interrupted D1 calls."""
    require(target == TARGETS['branch2'] and target['db'] != TARGETS['main']['db'], 'Wrong CRM target')
    file = Path(__file__).resolve().parent.parent / 'migrations/0166_crm_positions.sql'
    require(hashlib.sha256(file.read_bytes()).hexdigest() ==
            '10fecb35db7a68295e7e9b5bbc296881f942f1793635d5a2c5e6494f9f5f7c8f', 'Unexpected CRM schema')
    probe = """SELECT name FROM pragma_table_info('crm_leads')
               UNION ALL SELECT name FROM sqlite_master WHERE name IN
               ('crm_position_events','idx_crm_pipeline_board','crm_position_created','crm_position_changed')"""
    def schema():
        return {row['name'] for row in execute(probe)}
    have = schema()
    require({'stage', 'revision', 'owner_user_id'}.issubset(have), 'Missing CRM foundation')
    expected = {'pipeline_id', 'custom_stage', 'idx_crm_pipeline_board',
                'crm_position_events', 'crm_position_created', 'crm_position_changed'}
    details = file.with_name('0167_crm_details.sql')
    require(hashlib.sha256(details.read_bytes()).hexdigest() ==
            '2994379dd9fa8331ad11fea3d89516f834a59f8c3147536db19b3b7c3382b66a', 'Unexpected CRM details schema')
    expected.add('details_json')
    if expected.issubset(have):
        return
    statement = ''
    for line in file.read_text().splitlines(True):
        statement += line
        if sqlite3.complete_statement(statement):
            if not any('ADD COLUMN ' + key + ' ' in statement and key in have
                       for key in ('pipeline_id', 'custom_stage')):
                execute(statement)
            statement = ''
    if 'details_json' not in have:
        execute(details.read_text())
    require(expected.issubset(schema()), 'Incomplete CRM schema')
    print('CRM board schema verified on', target['name'], flush=True)


def ensure_crm_automation(target, execute):
    require(target == TARGETS['branch2'] and target['db'] != TARGETS['main']['db'], 'Wrong CRM target')
    file = Path(__file__).resolve().parent.parent / 'migrations/0168_crm_automation.sql'
    require(hashlib.sha256(file.read_bytes()).hexdigest() ==
            'ff569d86300a6badc4f60ae307fc8c1aee5b5bcb690c5e1941faada55f0104c1', 'Unexpected CRM automation schema')
    expected = {'crm_rules', 'crm_rule_history', 'crm_rules_created', 'crm_rules_changed',
                'crm_enabled_rules', 'crm_routing_log', 'idx_crm_rotation', 'crm_route_created',
                'crm_stage_task', 'idx_crm_contact_threads', 'crm_route_inbound', 'auto_route'}

    def schema():
        return {row['name'] for row in execute("""SELECT name FROM pragma_table_info('crm_leads')
                UNION ALL SELECT name FROM sqlite_master WHERE name LIKE 'crm_%' OR name LIKE 'idx_crm_%'""")}

    have = schema()
    if expected.issubset(have):
        return
    require({'pipeline_id', 'details_json', 'crm_tasks', 'crm_conversations', 'crm_messages',
             'crm_manager_permissions', 'crm_pipeline_settings'}.issubset(have), 'Missing CRM tables')
    execute("""SELECT t.work_date,t.work_until,a.status,a.finished_at FROM team_timesheet t
               LEFT JOIN team_attendance_marks a ON a.work_date=t.work_date AND a.manager_id=t.manager_id LIMIT 0""")
    statement = ''
    for line in file.read_text().splitlines(True):
        statement += line
        if sqlite3.complete_statement(statement):
            if 'ADD COLUMN auto_route ' not in statement or 'auto_route' not in have:
                execute(statement)
            statement = ''
    require(expected.issubset(schema()), 'Incomplete CRM automation schema')
    print('CRM automation schema verified on', target['name'], flush=True)


def ensure_crm_channels(target, execute):
    require(target == TARGETS['branch2'] and target['db'] != TARGETS['main']['db'], 'Wrong CRM target')
    file = Path(__file__).resolve().parent.parent / 'migrations/0169_crm_channels.sql'
    require(hashlib.sha256(file.read_bytes()).hexdigest() ==
            '4c53279346e787a4c1c62515c976b33eed3da2c715ded602bce36d41a5f35505', 'Unexpected CRM channel schema')
    expected = {'crm_channel_events', 'crm_channel_apply', 'crm_channel_status', 'crm_retry_events',
                'crm_retry_apply', 'idx_crm_channel_messages', 'idx_crm_delivery_issues'}

    def schema():
        return {r['name'] for r in execute("SELECT name FROM sqlite_master "
                                           "WHERE name LIKE 'crm_%' OR name LIKE 'idx_crm_%'")}

    have = schema()
    if expected.issubset(have):
        return
    require({'crm_channel_accounts', 'crm_messages', 'crm_outbox', 'crm_rules'}.issubset(have),
            'Missing CRM channel tables')
    statement = ''
    for line in file.read_text().splitlines(True):
        statement += line
        if sqlite3.complete_statement(statement):
            execute(statement)
            statement = ''
    require(expected.issubset(schema()), 'Incomplete CRM channel schema')
    execute('SELECT state,mode,revision FROM crm_channel_status LIMIT 0')
    print('CRM channels schema verified on', target['name'], flush=True)


def ensure_crm_customers(target, execute):
    require(target == TARGETS['branch2'] and target['db'] != TARGETS['main']['db'], 'Wrong CRM target')
    file = Path(__file__).resolve().parent.parent / 'migrations/0170_crm_customers.sql'
    require(hashlib.sha256(file.read_bytes()).hexdigest() ==
            '2e6323d9cc091440b821d2386a20a73d6cb51ef439b95fb88f236b749b89535a', 'Unexpected CRM customers schema')
    expected = {'crm_customer_contacts', 'idx_crm_customer_contacts', 'crm_customer_log',
                'crm_customer_linked', 'crm_customer_unlink', 'crm_archive_log', 'archived'}

    def schema():
        return {row['name'] for row in execute("""SELECT name FROM pragma_table_info('crm_leads')
                UNION ALL SELECT name FROM sqlite_master WHERE name LIKE 'crm_%' OR name LIKE 'idx_crm_%'""")}

    have = schema()
    if expected.issubset(have):
        return
    require({'crm_contacts', 'crm_leads', 'crm_events', 'crm_channel_status'}.issubset(have), 'Missing CRM tables')
    statement = ''
    for line in file.read_text().splitlines(True):
        statement += line
        if sqlite3.complete_statement(statement):
            if 'ADD COLUMN archived ' not in statement or 'archived' not in have:
                execute(statement)
            statement = ''
    require(expected.issubset(schema()), 'Incomplete CRM customers schema')
    print('CRM customers schema verified on', target['name'], flush=True)


def ensure_crm_progress(target, execute):
    require(target == TARGETS['branch2'] and target['db'] != TARGETS['main']['db'], 'Wrong CRM target')
    file = Path(__file__).resolve().parent.parent / 'migrations/0171_crm_progress.sql'
    require(hashlib.sha256(file.read_bytes()).hexdigest() ==
            '49b0a8bff179db7b8d17f5d0fbb0c57e1e8fa3957cedad0aa6241c154de2ae28', 'Unexpected CRM progress schema')
    expected = {'crm_progress_stages', 'crm_stage_limits', 'crm_stage_clock', 'crm_progress_log',
                'crm_progress_targets', 'crm_progress_apply', 'crm_progress_order', 'crm_reply_targets',
                'crm_progress_sent', 'crm_progress_confirmed', 'crm_initial_task'}

    def schema():
        return {r['name'] for r in execute("SELECT name FROM sqlite_master "
                                           "WHERE name LIKE 'crm_%' OR name LIKE 'idx_crm_%'")}

    have = schema()
    if expected.issubset(have):
        return
    require({'crm_order_links', 'crm_messages', 'crm_position_events', 'crm_enabled_rules', 'crm_tasks'}.issubset(have),
            'Missing CRM progress tables')
    statement = ''
    for line in file.read_text().splitlines(True):
        statement += line
        if sqlite3.complete_statement(statement):
            execute(statement)
            statement = ''
    require(expected.issubset(schema()), 'Incomplete CRM progress schema')
    execute('SELECT seq,target FROM crm_reply_targets LIMIT 0')
    execute('SELECT entered,hours FROM crm_stage_clock JOIN crm_stage_limits USING(pipeline_id,stage) LIMIT 0')
    print('CRM progress schema verified on', target['name'], flush=True)


def main(branch, mode):
    target, env = TARGETS[branch], os.environ
    require(mode in ('config', 'dry', 'publish', 'inspect'), 'Invalid mode')
    if mode == 'publish' or (mode == 'config' and env['GITHUB_EVENT_NAME'] == 'workflow_dispatch'):
        authorize(branch, env)
    if mode == 'inspect':
        require(branch == 'main' and env['GITHUB_REF'] == 'refs/heads/main'
                and env['GITHUB_EVENT_NAME'] == 'push', 'Only a read-only main audit is allowed')
    def git(*args):
        return subprocess.check_output(['git', *args], text=True).strip()
    require(git('rev-parse', 'HEAD') == env['GITHUB_SHA'], 'Unexpected checkout')
    # Lock the complete reviewed JSONC (including any optional overrides).
    require(git('hash-object', 'wrangler.jsonc') == target['config'], 'Unreviewed wrangler.jsonc')
    if mode == 'config':
        return
    config = Path('dist') / target['worker'].replace('-', '_') / 'wrangler.json'
    validate_bundle(target, json.loads(config.read_text()))

    def run(command, *args):
        if command == 'deploy' and branch == 'branch2':
            # Only after both active and candidate bindings have passed validation.
            def execute(sql):
                url = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/d1/database/{target['db']}/query"
                req = Request(url, data=json.dumps({'sql': sql}).encode(), headers={
                    'Authorization': 'Bearer ' + env['CLOUDFLARE_API_TOKEN'],
                    'Content-Type': 'application/json', 'User-Agent': 'Orders-release'})
                with urlopen(req, timeout=30) as response:
                    data = json.load(response)
                require(data['success'] and data['result'][0]['success'], 'CRM schema check failed')
                return data['result'][0]['results']
            ensure_crm_positions(target, execute)
            ensure_crm_automation(target, execute)
            ensure_crm_channels(target, execute)
            ensure_crm_customers(target, execute)
            ensure_crm_progress(target, execute)
            ensure_head(branch)
        cmd = ['node_modules/.bin/wrangler', 'versions', command, '--name', target['worker'],
               '--config', str(config), '--message', branch + ' ' + env['GITHUB_SHA'], *args]
        if command == 'upload':
            cmd.extend(['--strict', '--keep-vars'])
        child = dict(env, WRANGLER_SEND_METRICS='false', NO_COLOR='1')
        child.pop('GH_TOKEN', None)
        result = subprocess.run(cmd, env=child, text=True, stdout=subprocess.PIPE)
        print(result.stdout, flush=True)
        result.check_returncode()
        return result.stdout

    if mode == 'dry':
        run('upload', '--dry-run')
        return
    require(env['CLOUDFLARE_ACCOUNT_ID'] == ACCOUNT, 'Wrong Cloudflare account')
    root = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}/workers/scripts/{target['worker']}"

    def api(path):
        response = get(root + path, env['CLOUDFLARE_API_TOKEN'])
        require(response['success'], 'Cloudflare read failed')
        return response['result']

    if mode == 'inspect':
        print('Verified active bindings, no deployment', current(target, api))
        return
    promote(branch, api, run, ensure_head)


if __name__ == '__main__':
    main(*sys.argv[1:])
