"""Offline negative tests. No credentials, HTTP requests or D1 connections."""
import runpy
import unittest
from pathlib import Path

r = runpy.run_path(str(Path(__file__).with_name('release.py')))
targets = r['TARGETS']


class Guards(unittest.TestCase):
    def test_approval(self):
        env = dict(GITHUB_REPOSITORY=r['REPO'], GITHUB_REPOSITORY_ID='1342748454',
                   GITHUB_REF='refs/heads/main', GITHUB_EVENT_NAME='workflow_dispatch',
                   GITHUB_SHA='a'*40, APPROVED_SHA='a'*40, GITHUB_RUN_ATTEMPT='1',
                   GITHUB_ACTOR='dymovicd123', GITHUB_TRIGGERING_ACTOR='dymovicd123',
                   GITHUB_ACTOR_ID='278886646')
        r['authorize']('main', env)
        for key, value in dict(GITHUB_EVENT_NAME='push', GITHUB_REF='refs/tags/main', APPROVED_SHA='b'*40,
                               GITHUB_RUN_ATTEMPT='2', GITHUB_ACTOR_ID='0', GITHUB_TRIGGERING_ACTOR='other',
                               GITHUB_REPOSITORY_ID='0').items():
            with self.assertRaises(ValueError):
                r['authorize']('main', {**env, key:value})
        with self.assertRaises(ValueError):
            r['authorize']('branch2', env)
        r['authorize']('branch2', dict(env, GITHUB_EVENT_NAME='push', GITHUB_REF='refs/heads/branch2'))

    def test_crm_positions(self):
        import sqlite3
        for partial in (False, True):
            db = sqlite3.connect(':memory:')
            db.row_factory = sqlite3.Row
            db.executescript(Path('migrations/0155_crm_foundation.sql').read_text())
            db.execute("INSERT INTO crm_leads(id,name,source,created_at,updated_at,actor_id,actor_name) "
                       "VALUES ('old','Test','manual','','',1,'A')")
            if partial:
                db.execute("ALTER TABLE crm_leads ADD COLUMN pipeline_id TEXT NOT NULL DEFAULT 'default'")
            with self.assertRaises(ValueError):
                r['ensure_crm_positions'](targets['main'], lambda _: self.fail('Unexpected main DB call'))
            for _ in range(2):
                r['ensure_crm_positions'](targets['branch2'], db.execute)
            self.assertEqual(tuple(db.execute('SELECT pipeline_id,custom_stage,stage,revision FROM crm_leads').fetchone()),
                             ('default', None, 'new', 1))
            for name in ('0157_crm_inbox','0159_crm_tasks','0160_crm_pipeline_settings','0161_crm_management'):
                db.executescript(Path('migrations/' + name + '.sql').read_text())
            db.executescript("""CREATE TABLE team_timesheet(manager_id,work_date,work_until);
                              CREATE TABLE team_attendance_marks(manager_id,work_date,status,finished_at);""")
            if partial:
                db.execute('ALTER TABLE crm_leads ADD COLUMN auto_route INTEGER NOT NULL DEFAULT 0')
            with self.assertRaises(ValueError):
                r['ensure_crm_automation'](targets['main'], lambda _: self.fail('Unexpected main DB call'))
            for _ in range(2):
                r['ensure_crm_automation'](targets['branch2'], db.execute)
            self.assertEqual(tuple(db.execute('SELECT auto_route,revision,owner_user_id FROM crm_leads').fetchone()),
                             (0, 1, None))
            self.assertEqual(db.execute('SELECT COUNT(*) FROM crm_routing_log').fetchone()[0], 0)
            with self.assertRaises(ValueError):
                r['ensure_crm_channels'](targets['main'], lambda _: self.fail('Unexpected main DB call'))
            db.execute("INSERT INTO crm_channel_accounts VALUES ('old','other','Old','external','connected')")
            for _ in range(2):
                r['ensure_crm_channels'](targets['branch2'], db.execute)
            self.assertEqual(tuple(db.execute('SELECT state,mode,revision FROM crm_channel_status').fetchone()),
                             ('connected', 'enabled', 0))
            with self.assertRaises(ValueError):
                r['ensure_crm_customers'](targets['main'], lambda _: self.fail('Unexpected main DB call'))
            if partial:
                db.execute('ALTER TABLE crm_leads ADD COLUMN archived INTEGER NOT NULL DEFAULT 0')
            for _ in range(2):
                r['ensure_crm_customers'](targets['branch2'], db.execute)
            self.assertEqual(db.execute('SELECT archived FROM crm_leads').fetchone()[0], 0)
            db.executescript(Path('migrations/0156_crm_order_links.sql').read_text())
            with self.assertRaises(ValueError):
                r['ensure_crm_progress'](targets['main'], lambda _: self.fail('Unexpected main DB call'))
            for _ in range(2):
                r['ensure_crm_progress'](targets['branch2'], db.execute)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM crm_progress_log').fetchone()[0], 0)
            db.close()

    def test_bindings(self):
        for branch, target in targets.items():
            other = targets['main' if branch == 'branch2' else 'branch2']
            db = dict(binding='DB', database_id=target['db'], database_name=target['name'])
            buckets = [dict(binding='CRM_MEDIA', bucket_name=target['bucket'])] if target['bucket'] else []
            cfg = dict(name=target['worker'], main='index.js', assets=dict(directory='../client'),
                       keep_vars=True, d1_databases=[db], r2_buckets=buckets)
            r['validate_bundle'](target, cfg)
            for bad in [dict(name=other['worker']), dict(d1_databases=[dict(db, database_id=other['db'])]),
                        dict(d1_databases=[db,db]), dict(d1_databases=[dict(db, preview_database_id=other['db'])]),
                        dict(r2_buckets=[dict(binding='CRM_MEDIA', bucket_name='wrong')]), dict(env={'x':cfg})]:
                with self.assertRaises(ValueError):
                    r['validate_bundle'](target, {**cfg, **bad})

    def test_only_verified_candidate_can_receive_traffic(self):
        old, new = ['00000000-0000-0000-0000-00000000000'+n for n in '12']
        for branch, target in targets.items():
            for fault in ('active','candidate','extra','wrong_bucket','stale','split','race','none'):
                calls, heads = [], []
                def head(_):
                    if fault == 'stale' and heads:
                        raise ValueError('stale')
                    heads.append(True)
                def run(command, *args):
                    calls.append((command,*args))
                    return 'Worker Version ID: '+new
                def api(path):
                    if path.startswith('/deployments'):
                        active = new if len(calls)==2 or (calls and fault=='race') else old
                        return {'deployments':[{'versions':[dict(version_id=active,percentage=50 if fault=='split' else 100)]}]}
                    version = path.split('/')[-1]
                    swap = (fault=='candidate' and version==new) or (fault=='active' and version==old)
                    db = dict(type='d1',name='DB',id=target['db'] if not swap else 'wrong')
                    bindings = [db,db] if fault=='extra' else [db]
                    if target['bucket'] or fault=='wrong_bucket':
                        bindings.append(dict(type='r2_bucket',name='CRM_MEDIA',
                                             bucket_name='wrong' if fault=='wrong_bucket' else target['bucket']))
                    return dict(id=version,resources=dict(bindings=bindings))
                if fault=='none':
                    r['promote'](branch,api,run,head)
                    self.assertEqual(calls,[('upload',),('deploy',new+'@100%','--yes')])
                else:
                    with self.assertRaises(ValueError):
                        r['promote'](branch,api,run,head)
                    self.assertNotIn('deploy', [c[0] for c in calls])


if __name__ == '__main__':
    unittest.main()
