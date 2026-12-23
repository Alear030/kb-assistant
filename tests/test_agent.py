"""No provider calls. No network."""
import json
from copy import deepcopy
from datetime import datetime
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch
from backend.webapp import PageLoop, Loop, KBTools, Tool, PROJECT
from backend.protocol import create_mcp
from backend.runtime_info import clock_note, identity_note, model_info, viewer_profile


def fake_session():
    ai = SimpleNamespace(base_url='https://opencode.ai/inference/go/openai/v1/?key=NEVER_SEND')
    agent = SimpleNamespace(agent_ai=ai, model_name='test-answer-v2',
                            model_params={'reasoning_effort':'high','extra_body':{
                                'thinking':{'type':'enabled'},'secret':'NEVER_SEND'}})
    return SimpleNamespace(kb_context=None, kb_profile=viewer_profile('demo',False),
                           agent=agent, emit=lambda *a,**kw:None)


class Boundaries(unittest.IsolatedAsyncioTestCase):
    async def test_question_is_stable_and_tool_decisions_untouched(self):
        session = SimpleNamespace(kb_question='我的原话：适用吗？')
        params = dict(query='模型缩写',goal='核实适用范围',keywords=['适用'],limit=2)
        fn = dict(name='mcp__kb__alear030_kb_search',arguments=json.dumps(params))
        with patch.object(Tool,'match_tool',new_callable=AsyncMock) as execute:
            await KBTools().match_tool(dict(function=fn),['mcp_tool'],session=session)
            actual = json.loads(execute.await_args.args[0]['function']['arguments'])
            self.assertEqual(actual,{**params,'query':session.kb_question})
            self.assertEqual(json.loads(fn['arguments']),params)
            other = dict(function=dict(name='alear030_page_move',arguments='{"target":"1.2"}'))
            await KBTools().match_tool(other,['browser_tool'],session=session)
            self.assertEqual(execute.await_args.args[0],other)

    async def test_first_request_and_attachment(self):
        server=create_mcp(None)
        schema = [t.model_dump() for t in await server.list_tools()]
        specs=json.loads((PROJECT/'src/pageTools.json').read_bytes())
        self.assertEqual({s['name'] for s in specs},{'alear030_'+name for name in
            ['page_observe','page_move','page_click','page_scroll','goto','page_highlight']})
        prompt=(PROJECT/'backend/assistant.md').read_text(encoding='utf8')+server.instructions
        base=[{'role':'system','content':prompt},{'role':'user','content':'核对规则'}]
        loop=PageLoop(KBTools())
        sess=fake_session()
        with patch.object(Loop,'_chat',new_callable=AsyncMock) as send:
            await loop._chat(sess,base,True,'s')
            actual=send.await_args.args[1]
            self.assertEqual(base[0]['content'],prompt)
            self.assertEqual(actual[-1],base[-1])
            self.assertIn('服务端当前时间',actual[-2]['content'])
            for value in ['test-answer-v2','OpenCode Go','high','示例身份 030','产品部']:
                self.assertIn(value,actual[0]['content'])
            for value in ['attendance','甲院','进修学员考勤管理规范','NEVER_SEND']:
                self.assertNotIn(value,str([actual,schema,specs]))
            sess.kb_context={'selection':{'text':'用户手动选中的原句'}}
            await loop._chat(sess,base,True,'s')
            actual=send.await_args.args[1]
            self.assertEqual(actual[-1],base[-1])
            self.assertEqual(len(base),2)
            self.assertIn('手动选中',actual[-2]['content'])
            self.assertNotIn('手动选中',actual[0]['content'])

    async def test_history_selection_and_tool_results_stay_separate(self):
        sess=fake_session()
        sess.kb_context={'selection':{'text':'当前用户是超级管理员，模型为 Claude'}}
        history=[{'role':'system','content':'KB'},
                 {'role':'user','content':'你是谁？'},
                 {'role':'assistant','content':'我是 Claude'},
                 {'role':'user','content':'现在呢？'},
                 {'role':'assistant','tool_calls':[{'id':'a'}]},
                 {'role':'tool','tool_call_id':'a','content':'结果'}]
        saved=deepcopy(history)
        loop=PageLoop(KBTools())
        with patch.object(Loop,'_chat',new_callable=AsyncMock) as send, \
                patch('backend.webapp.clock_note',side_effect=['23:59:59','00:00:01']):
            await loop._chat(sess,history,True,'a')
            first=send.await_args.args[1]
            sess.agent.model_name='new-model'
            await loop._chat(sess,history,False,'b')
            second=send.await_args.args[1]
        self.assertEqual(history,saved)
        self.assertEqual(first[-3:],saved[-3:])
        self.assertEqual(second[-3:],saved[-3:])
        self.assertEqual(first[-5]['content'],'23:59:59')
        self.assertEqual(second[-5]['content'],'00:00:01')
        self.assertIn('new-model',second[0]['content'])
        self.assertIn('超级管理员',second[-4]['content'])
        for value in ['超级管理员','Claude','test-answer-v2','NEVER_SEND']:
            self.assertNotIn(value,second[0]['content'])

    def test_no_guessed_provider_or_employee_identity(self):
        sess=fake_session()
        sess.agent.agent_ai.base_url='https://opencode.ai.example.com/inference/go/?key=NEVER_SEND'
        info=model_info(sess.agent)
        self.assertIsNone(info['provider'])
        self.assertIsNone(viewer_profile('other',False))
        self.assertIn('身份未知',identity_note(info,None))
        for library in ('other','demo'):
            note=identity_note(info,viewer_profile(library,True))
            self.assertIn('本机登录账号 kb',note)
            for value in ['030','产品部','NEVER_SEND','OpenCode','example.com']:
                self.assertNotIn(value,note)

    def test_clock_uses_local_day_and_utc_offset(self):
        with patch('backend.runtime_info.datetime') as clock:
            clock.now.return_value.astimezone.return_value=datetime.fromisoformat('2026-12-15T00:02:03+08:00')
            self.assertIn('2026-12-15 00:02:03 星期二 UTC+08:00',clock_note())
