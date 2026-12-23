import asyncio
import json
import unittest
from types import SimpleNamespace
from backend.webapp import ActivityChannel, KBTools


class PublicEvents(unittest.IsolatedAsyncioTestCase):
    def test_no_private_fields_in_live_or_replay(self):
        channel=ActivityChannel()
        sub=channel.subscribe()
        def send(event,**content):
            channel.publish(dict(event=event,content=content,stream_id='1'))
        send('LoopStart')
        send('ModelStart')
        for _ in range(6):
            send('AssistantThinking',reasoning_delta='PRIVATE_MARKER')
        send('AssistantThinkingStreamEnd')
        send('StreamEnd',usage={'prompt_tokens':14,'completion_tokens':16,'total_tokens':30,
                                'completion_tokens_details':{'reasoning_tokens':8},'details':'PRIVATE_MARKER'})
        send('LoopEnd')
        live=[sub.queue.get_nowait() for _ in range(sub.queue.qsize())]
        self.assertEqual(live,list(channel.replay))
        self.assertNotIn('PRIVATE_MARKER',str(live))
        self.assertEqual([x['event'] for x in live],['LoopStart','ModelStart','ThinkingStart','ThinkingEnd','StreamEnd','LoopEnd'])
        self.assertEqual(live[-2]['content']['usage'],dict(input=14,output=16,total=30,reasoning=8))

    async def test_parallel_inputs_and_complete_output(self):
        channel=ActivityChannel()
        tools=KBTools()
        def emit(content,event='AssistantToolCallUpdate'):
            channel.publish(dict(event=event,content=content))
        name='mcp__kb__alear030_kb_search'
        @tools.tool_register(tool_name=name,tool_autho='mcp_tool',tool_parameters={'type':'object'})
        async def fake(arguments,runtime):
            await asyncio.sleep(0)
            return json.dumps({'body':arguments['goal']*25000,'token_info':{'api_key':'PRIVATE_MARKER'}})
        async def run(key):
            fn=dict(name=name,arguments=json.dumps(dict(query='old',goal=key)))
            return await tools.match_tool(dict(function=fn,id=key),['mcp_tool'],
                         session=SimpleNamespace(kb_question='original'),emit=emit)
        results=await asyncio.gather(run('a'),run('b'))
        for result in results:
            self.assertIn('已截断',result.tool_call_result['content'])
        self.assertNotIn('PRIVATE_MARKER',str(channel.replay))
        done=[e['content'] for e in channel.replay if e['content']['tool_call_state']=='success']
        self.assertEqual(len(done),2)
        for event in done:
            self.assertEqual(event['tool_call_args']['query'],'original')
            self.assertEqual(event['model_args']['query'],'old')
            self.assertEqual(event['tool_call_return']['body'],event['tool_call_id']*25000)
            self.assertTrue(event['model_truncated'])

    async def test_browser_return_and_failure(self):
        channel=ActivityChannel()
        tools=KBTools()
        def emit(content,event='AssistantToolCallUpdate'):
            channel.publish(dict(event=event,content=content))
        name='alear030_page_move'
        async def move(arguments,runtime):
            return json.dumps(dict(target=arguments['target'],clicked=False))
        extra={name:dict(enabled=True,wants_runtime=True,raw_arguments=True,tool_autho='browser_tool',function=move)}
        for params in ['{"target":"2.1"}','{bad']:
            await tools.match_tool(dict(function=dict(name=name,arguments=params),id='c'),['browser_tool'],
                                  emit=emit,extra_tools=extra)
        events=[x['content'] for x in channel.replay]
        self.assertEqual(events[-2]['tool_call_return'],{'target':'2.1','clicked':False})
        self.assertEqual(events[-1]['tool_call_state'],'error')
        self.assertEqual(events[-1]['tool_call_args'],'{bad')
        self.assertEqual(events[-1]['tool_call_return']['error'],'invalid_tool_arguments')
