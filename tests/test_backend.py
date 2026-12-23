import asyncio
import json
import unittest
from copy import deepcopy
from starlette.testclient import TestClient
from backend.library import Library, fingerprint
from backend.protocol import create_mcp
from backend.retrieval import examples, ExampleSearch
from backend.service import serve


class Contract(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        cls.docs, cls.secs = examples()

    def setUp(self):
        self.lib = Library(self.docs,self.secs,ExampleSearch())
        self.version = self.docs['attendance']['source_version']

    async def test_schema_and_text(self):
        app = create_mcp(self.lib)
        schema = await app.list_tools()
        self.assertEqual({t.name for t in schema},{'alear030_kb_'+key for key in ['search','list','get_card','find','read_section']})
        for t in schema:
            self.assertTrue(t.annotations.readOnlyHint and t.outputSchema and t.description)
            self.assertFalse(t.inputSchema['additionalProperties'])
            self.assertNotIn('甲院',str(t))
        for key,args in [('search',dict(query='适用吗',goal='交接',keywords=['交接'])),('list',{}),
                         ('get_card',dict(doc='attendance')),('find',dict(doc='attendance',text='返岗')),
                         ('read_section',dict(doc='attendance',source_version=self.version,sid='attendance-3'))]:
            content,data = await app.call_tool('alear030_kb_'+key,args)
            self.assertEqual(json.loads(content[0].text),data)
        for key,args in [('list',{'customer':'甲院'}),('list',dict(filters={'anything':'a'})),
                         ('search',dict(query='a',goal='b',keywords=['a'],limit=21))]:
            with self.assertRaises(Exception):
                await app.call_tool('alear030_kb_'+key,args)

    def test_direct_and_links(self):
        card = self.lib.card('attendance')
        self.assertEqual(len(card['sections']),6)
        entry = self.lib.read(card['id'],card['source_version'],card['sections'][-1]['id'])
        self.assertEqual(self.lib.read(entry['link'])['text'],entry['text'])
        self.assertEqual(self.lib.card(entry['link']),card)
        for args in [('attendance','x','attendance-3'),('attendance',self.version,'handoff-2'),
                     ('attendance',self.version,'attendance-2',-1,10),
                     (entry['link'].replace(self.version,'stale'),),('https://other.example/test',)]:
            with self.assertRaises(ValueError):
                self.lib.read(*args)

    def test_section_id_in_doc(self):
        whole = self.lib.read('attendance',self.version,'attendance-3')
        self.assertEqual(self.lib.read('attendance-3'),whole)
        self.assertEqual(self.lib.read('attendance-3',self.version,'attendance-3'),whole)
        self.assertEqual(whole['source_version'],self.version)
        self.assertEqual(self.lib.read('attendance',None,'attendance-3'),whole)
        self.assertEqual(self.lib.card('attendance-3'),self.lib.card('attendance'))
        self.assertEqual(self.lib.reader('attendance-3',self.version)['id'],'attendance')
        for args in [('attendance-3','stale'),('attendance-3',None,'attendance-2'),('attendance-99',),('attendance',)]:
            with self.assertRaises(ValueError):
                self.lib.read(*args)
        sid = 'attendance@abc#3'
        tail = Library(self.docs,{(sid if k=='attendance-3' else k):(dict(v,id=sid) if k=='attendance-3' else v)
                                  for k,v in self.secs.items()},ExampleSearch())
        self.assertEqual(tail.read('attendance@abc',None,sid)['text'],whole['text'])
        for args in [('attendance@xyz',None,sid),('attendance@abc','stale',sid),('attendance@abc',)]:
            with self.assertRaises(ValueError):
                tail.read(*args)
        limited = Library(self.docs,self.secs,ExampleSearch(),allowed={'handoff'})
        with self.assertRaises(ValueError):
            limited.read('attendance-3')

    def test_counts_scope_paging(self):
        self.assertEqual(self.lib.list_docs()['total'],8)
        self.assertEqual(self.lib.list_docs({'status':'历史'})['total'],1)
        groups = self.lib.list_docs(group_by='customer')['items']
        self.assertEqual(sum(row['count'] for row in groups),8)
        p = self.lib.list_docs(limit=2)
        seen = []
        while True:
            seen += [item['id'] for item in p['items']]
            if p['next'] is None:
                break
            with self.assertRaises(ValueError):
                self.lib.list_docs({'customer':'甲院'},2,p['next'])
            p = self.lib.list_docs(None,2,p['next'])
        self.assertEqual(len(set(seen)),8)
        scope = Library(self.docs,self.secs,ExampleSearch(),allowed=['handoff'])
        self.assertEqual(scope.list_docs()['total'],1)
        with self.assertRaises(ValueError):
            scope.card('attendance')
        with self.assertRaises(ValueError):
            scope.find(self.lib.card('attendance')['link'],'职工')

    def test_find(self):
        result = self.lib.find('attendance','返岗',limit=1)
        expected = sum(p['text'].count('返岗') for p in self.lib.by['attendance'])
        seen = []
        while True:
            self.assertEqual(result['total'],expected)
            for hit in result['items']:
                self.assertEqual(self.lib.read(hit['link'])['text'],'返岗')
                seen.append(hit['link'])
            if result['next'] is None:
                break
            result = self.lib.find('attendance','返岗',limit=1,cursor=result['next'])
        self.assertEqual(len(set(seen)),expected)

    def single(self, text):
        d = deepcopy(self.docs['attendance-archive'])
        d['card'].update(summary='甲院',points=['需要交接'])
        s = dict(self.secs['old-attendance-1'],text=text,text_sha256=fingerprint(text))
        lib = Library({d['id']:d},{s['id']:s},ExampleSearch())
        return lib,(d['id'],d['source_version'],s['id'])

    def test_split_and_resume(self):
        for raw in ['😀甲','甲院需要交接','甲'*4800+'\n\n'+'乙'*8210,'甲'*201+'。'+'丙'*1598]:
            lib,args = self.single(raw)
            card = lib.card(args[0])
            self.assertNotEqual((card['summary'] or '')+''.join(card['points']),raw)
            cursor=None
            got=''
            while True:
                r = lib.read(*args,cursor=cursor)
                self.assertLessEqual(len(r['text']),6000)
                self.assertNotEqual(r['text'],raw)
                self.assertEqual(len(got),r['start'])
                self.assertEqual(lib.read(r['link'])['text'],r['text'])
                if raw.startswith('甲'*4800) and not got:
                    self.assertEqual(r['end'],4802)
                got += r['text']
                cursor = r['next']
                if not cursor:
                    break
            self.assertEqual(got,raw)
        lib,args = self.single('甲')
        with self.assertRaises(ValueError):
            lib.read(*args)
        lib,args = self.single('😀甲甲甲')
        hits = lib.find(args[0],'甲甲')
        self.assertEqual([h['start'] for h in hits['items']],[1,2])
        self.assertTrue(all(h['context'] is None for h in hits['items']))

    def test_web_access(self):
        app = serve(self.lib,5197,'secret')
        with TestClient(app,base_url='http://127.0.0.1:5197') as client:
            self.assertEqual(client.get('/status').status_code,403)
            client.headers['authorization']='Bearer secret'
            self.assertEqual(client.get('/status').status_code,200)
            self.assertEqual(client.get('/status',headers={'Origin':'https://other.example'}).status_code,403)
            self.assertEqual(client.post('/reader',json={'doc':'attendance','source_version':'bad'}).status_code,409)
            self.assertEqual(client.post('/reader',json={'doc':'attendance','source_version':self.version}).status_code,200)
