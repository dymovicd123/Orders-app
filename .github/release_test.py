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
