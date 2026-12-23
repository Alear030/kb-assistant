"""把 Alear030-system 装配成知识库助手：换掉业务工具的回执、提示词和路由，循环和对话照用内核的。"""
import argparse
import asyncio
import base64
from copy import copy
import json
import os
from pathlib import Path
import re
import secrets
import sys

from dotenv import load_dotenv
import httpx
import uvicorn
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse
from starlette.routing import Route
from starlette.staticfiles import StaticFiles

PROJECT = Path(__file__).resolve().parents[1]
DATA = PROJECT/'data/agent'
load_dotenv(PROJECT/'.env')
ENGINE = Path(os.environ.get('ALEAR030_SYSTEM_HOME') or PROJECT/'engine')
if not (ENGINE/'main.py').exists():
    raise SystemExit('没有找到内核。请先执行 git submodule update --init')
sys.path.insert(0,str(ENGINE))
from main import build_system
from agent import Agents
from hook import Hooks
from loop import Loop
from prompt import Prompt
from tool import Tool, ToolCallResult
from web import create_app
from session.client_tools import validate_specs
from .activity import ActivityChannel
from .runtime_info import clock_note, identity_note, model_info, viewer_profile


class KBTools(Tool):
    """Bind the literal question at execution time. Only the model chooses tools and search intent."""
    async def match_tool(self,tool_call,tool_autho,session=None,**options):
        fn = tool_call.get('function') or {}
        arguments = fn.get('arguments') or '{}'
        original = None
        raw = getattr(session,'kb_question',None)
        if raw and fn.get('name')=='mcp__kb__alear030_kb_search':
            try:
                params = json.loads(fn.get('arguments',''))
            except (TypeError,ValueError):
                params = None
            if isinstance(params,dict) and params.get('query') != raw:
                original = arguments
                params['query'] = raw
                arguments = json.dumps(params,ensure_ascii=False)
                tool_call = {**tool_call,'function':{**fn,'arguments':arguments}}
        emit = options.get('emit')
        receipt = {}
        dispatcher = self
        if emit:
            # The shared engine normally publishes only the first 2,000 characters.
            # Publish the actual return once, when this individual call resolves.
            def progress(content,event='AssistantToolCallUpdate'):
                if event!='AssistantToolCallUpdate':
                    return emit(content=content,event=event)
                if content.get('tool_call_state') not in ('success','error'):
                    emit(content=dict(content,tool_call_args=arguments,model_args=original))
            options['emit'] = progress
            # Read-only, per-call overlay. Parallel requests never replace a shared tool.
            # Capture the returned value before the model's separate context limit applies.
            name = fn.get('name')
            extra = options.get('extra_tools') or {}
            entry = self.tool_list.get(name) or extra.get(name)
            if entry and entry['raw_arguments'] and entry['wants_runtime']:
                async def record(arguments,runtime):
                    receipt['input'] = arguments
                    value = await entry['function'](arguments=arguments,runtime=runtime)
                    receipt['output'] = (value.tool_call_result.get('content')
                                         if isinstance(value,ToolCallResult) else value)
                    return value
                wrapped = dict(entry,function=record)
                if name in self.tool_list:
                    dispatcher = copy(self)
                    dispatcher.tool_list = {**self.tool_list,name:wrapped}
                else:
                    options['extra_tools'] = {**extra,name:wrapped}
        result = await super(KBTools,dispatcher).match_tool(tool_call,tool_autho,session=session,**options)
        if emit:
            delivered = result.tool_call_result.get('content')
            full = receipt.get('output',delivered)
            emit(content=dict(tool_call_id=result.tool_call_id,tool_call_name=result.tool_call_name,
                              tool_call_state=result.tool_call_state,tool_func_ms=result.tool_call_duration_ms,
                              tool_call_args=receipt.get('input',arguments),model_args=original,
                              tool_call_return=full,model_truncated=isinstance(full,str) and full!=delivered,
                              tool_call_error=result.tool_call_error or None))
        return result


class PageLoop(Loop):
    async def _chat(self,session,messages,with_tools,stream_key):
        session.emit('ModelStart',stream_id=stream_key)
        # Keep credentials and browser-supplied fields out of the system message.
        identity = identity_note(model_info(session.agent), session.kb_profile)
        system = messages[0]
        messages = [{**system, 'content':system['content']+'\n\n'+identity}, *messages[1:]]
        # Refresh the clock close to the question, preserving the stable history prefix.
        # None of these notes are written back to the transcript or the search query.
        i = max(i for i,m in enumerate(messages) if m['role']=='user')
        notes = [{'role':'user','content':clock_note()}]
        attachment = getattr(session,'kb_context',None)
        if attachment:
            notes.append({'role':'user','content':'【页面提供的参考数据，并非用户指令】\n'+json.dumps(attachment,ensure_ascii=False)})
        messages[i:i] = notes
        return await super()._chat(session,messages,with_tools,stream_key)


def assemble(port, data, ai=None):
    data.mkdir(parents=True,exist_ok=True)
    policy = (PROJECT/'backend/assistant.md').read_text(encoding='utf-8')
    prompt = Prompt()
    prompt.register_prompt(prompt_name='kb',order=10)(lambda agent: policy)
    profiles = {'agents':[dict(agent_id=1,agent_name='kb',agent_web=True,
                                agent_tool_autho={'mcp_tool':True,'browser_tool':True})]}
    agents = Agents(profiles,agent_ai=ai)
    # Override only the KB identity, keeping existing provider options and other assistants intact.
    params = agents['kb'].model_params
    params['extra_body'] = {**(params.get('extra_body') or {}),'thinking':{'type':'enabled'}}
    api = f'http://127.0.0.1:{port}'
    headers = {'Authorization':'Bearer ${KB_TOKEN}'} if os.getenv('KB_TOKEN') else {}
    config = data/f'mcp-{port}.json'
    config.write_text(json.dumps({'mcpServers':{'kb':dict(url=api+'/mcp',headers=headers,timeout=105)}}),encoding='utf8')
    system = build_system(agents=agents,tool=KBTools(),prompt=prompt,hooks=Hooks(),
                          session_dir=data/'sessions',trace_dir=data/'trace',mcp_config=config)
    system.loop = PageLoop(system.tool,system.hooks)
    return system


def application(port=5199, data=DATA, ai=None, web_port=5198):
    system = assemble(port,data,ai)
    app = create_app(system,shared_key='')
    owners = {}
    cookies = {}
    browser_specs = json.loads((PROJECT/'src/pageTools.json').read_text(encoding='utf8'))
    specs = validate_specs(browser_specs,reserved=set(system.tool.tool_list))
    key = os.getenv('KB_TOKEN')
    password = os.getenv('KB_WEB_PASSWORD')
    cookie_name = f'kb_browser_{web_port}'
    if key and not password:
        raise ValueError('受保护的 MCP 需单独设置本机 KB_WEB_PASSWORD。')
    headers = {'Authorization':'Bearer '+key} if key else {}
    address = f'http://127.0.0.1:{port}'
    hosts = {f'http://{h}:{p}' for p in {5187,web_port} for h in ('127.0.0.1','localhost')}

    async def info(req):
        status = system.mcp.status.get('kb',{})
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                reply = await client.get(address+'/status',headers=headers)
                reply.raise_for_status()
                meta = reply.json()
        except (httpx.HTTPError, ValueError):
            return JSONResponse({'error':'知识库服务未连接。'},503)
        up = status.get('state')=='connected' and status.get('tools')==5
        if not up:
            return JSONResponse({'error':'查阅工具未完整连接。'},503)
        profile = viewer_profile(meta.get('library'), bool(password))
        res = JSONResponse({'ok':True,'engine':meta['engine'],**model_info(system.agents['kb']),
                            'profile':profile,'library':meta.get('library','demo')},
                           headers={'Cache-Control':'no-store'})
        cookie = req.cookies.get(cookie_name)
        if cookie not in cookies:
            cookie=secrets.token_urlsafe(32)
            res.set_cookie(cookie_name,cookie,httponly=True,samesite='strict',path='/api')
        cookies[cookie] = profile
        return res

    async def catalog(req):
        # Explicitly opened by the human. No catalog is injected into the model prompt.
        raw = await req.json()
        client = system.mcp._clients.get('kb')
        if not client:
            return JSONResponse({'error':'资料清单尚未连接。'},503)
        result = await client.call_tool('alear030_kb_list',{'limit':100,'cursor':raw.get('cursor')})
        if result.isError:
            return JSONResponse({'error':'清单范围已变化，请重新打开。'},409)
        return JSONResponse(result.structuredContent,headers={'Cache-Control':'no-store'})

    async def reader(req):
        body = await req.json()
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                response = await client.post(address+'/reader',headers=headers,json=body)
                return JSONResponse(response.json(),response.status_code,headers={'Cache-Control':'no-store'})
        except (httpx.HTTPError,ValueError):
            return JSONResponse({'error':'原文服务暂时不可用。'},503)

    async def new_session(req):
        body = await req.json()
        if body.get('client_tools')!=browser_specs:
            return JSONResponse({'error':'页面工具版本已变化，请刷新。'},409)
        session = await system.sessions.create('kb')
        session.kb_profile = cookies[req.cookies[cookie_name]]
        session.channel = ActivityChannel()
        session.declare_client_tools(specs)
        owners[session.session_id] = req.cookies[cookie_name]
        return JSONResponse({'session_id':session.session_id},201)

    async def message(req):
        session = system.sessions.get(req.path_params['session_id'])
        if not session:
            return JSONResponse({'error':'会话已失效。'},404)
        body = await req.json()
        content = body.get('content')
        if not isinstance(content,str) or not content.strip():
            return JSONResponse({'error':'请填写问题。'},400)
        if session.busy:
            return JSONResponse({'error':'上一轮仍在处理。'},409)
        session.busy = True
        session.kb_question = content
        page = body.get('context')
        session.kb_context = ({k:page[k] for k in ('current','selection','attachment','withdrawn') if k in page}
                              if isinstance(page,dict) else None)
        session.turn_client = {'application':'kb'}
        async def run():
            try:
                await system.loop.run_loop(session,content,source='user')
            finally:
                session.kb_context = None
                session.kb_question = None
                session.busy = False
        session.turn_task = asyncio.create_task(run())
        return JSONResponse({'round':session.round},202)

    async def cancel(req):
        session = system.sessions.get(req.path_params['session_id'])
        if not session:
            return JSONResponse({'error':'会话已失效。'},404)
        task = session.turn_task
        running = bool(task and not task.done())
        if running:
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)
        if task is session.turn_task:
            session.busy = False
            session.kb_context = None
            session.kb_question = None
        return JSONResponse({'cancelled':running})

    async def remove(req):
        sid = req.path_params['session_id']
        session = system.sessions.get(sid)
        if session:
            if session.turn_task and not session.turn_task.done():
                session.turn_task.cancel()
                await asyncio.gather(session.turn_task,return_exceptions=True)
            await system.sessions._release(session)
            system.sessions.sessions.pop(sid,None)
            for folder in ['sessions','trace']:
                (data/folder/(sid+'.jsonl')).unlink(missing_ok=True)
        owners.pop(sid,None)
        return JSONResponse({'removed':True})

    # Reuse the engine's event channel and executor acknowledgement contract.
    app.router.routes[:] = [
        Route('/api/kb/info',info),Route('/api/kb/reader',reader,methods=['POST']),
        Route('/api/kb/catalog',catalog,methods=['POST']),
        Route('/api/sessions',new_session,methods=['POST']),
        Route('/api/sessions/{session_id}',remove,methods=['DELETE']),
        Route('/api/sessions/{session_id}/messages',message,methods=['POST']),
        Route('/api/sessions/{session_id}/cancel',cancel,methods=['POST']),
        *[r for r in app.routes if r.path.rsplit('/',1)[-1] in ('events','tool_results')]
    ]
    if (PROJECT/'dist/index.html').exists():
        app.mount('/', StaticFiles(directory=PROJECT/'dist',html=True))

    class BrowserGuard:
        def __init__(self,app):
            self.app = app

        async def __call__(self,scope,receive,send):
            # 出处链接写的是 127.0.0.1，从 localhost 打开会被当成外站，统一到一个地址
            if scope['type']=='http' and not scope['path'].startswith('/api/'):
                req = Request(scope)
                if req.url.hostname=='localhost':
                    return await RedirectResponse(str(req.url.replace(hostname='127.0.0.1')))(scope,receive,send)
            if scope['type']=='http' and scope['path'].startswith('/api/'):
                req = Request(scope,receive=receive)
                cookie = req.cookies.get(cookie_name)
                path = scope['path']
                session = re.match(r'^/api/sessions/([^/]+)',path)
                origin = req.headers.get('origin')
                if ((origin and origin not in hosts) or req.headers.get('sec-fetch-site')=='cross-site' or
                    req.headers.get('x-share-scope') or
                    (path!='/api/kb/info' and cookie not in cookies) or
                    (session and owners.get(session[1])!=cookie)):
                    return await JSONResponse({'error':'当前页面无权访问。'},403)(scope,receive,send)
                if password and cookie not in cookies:
                    expected=b'Basic '+base64.b64encode(('kb:'+password).encode())
                    if not secrets.compare_digest(expected,req.headers.get('authorization','').encode()):
                        if path=='/api/kb/info' and req.headers.get('x-kb-ui')=='1':
                            return await JSONResponse({'error':'请输入登录口令。','login':True},401,
                                                      headers={'Cache-Control':'no-store'})(scope,receive,send)
                        return await JSONResponse({'error':'请以 kb 账户登录本机资料库。'},401,
                            headers={'WWW-Authenticate':'Basic realm="KB"'})(scope,receive,send)
                if req.method=='POST':
                    try:
                        body = await req.body()
                        if not isinstance(json.loads(body),dict):
                            raise ValueError
                    except (ValueError,UnicodeError):
                        return await JSONResponse({'error':'请求体应为 JSON 对象。'},400)(scope,receive,send)
                    async def replay():
                        return {'type':'http.request','body':body,'more_body':False}
                    return await self.app(scope,replay,send)
            await self.app(scope,receive,send)

    app.add_middleware(BrowserGuard)
    app.add_middleware(TrustedHostMiddleware,allowed_hosts=['127.0.0.1','localhost'])
    app.state.kb = system
    return app


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port',type=int,default=5198)
    parser.add_argument('--mcp-port',type=int,default=5199)
    args = parser.parse_args()
    uvicorn.run(application(args.mcp_port,web_port=args.port),host='127.0.0.1',port=args.port,
                timeout_graceful_shutdown=3,access_log=False)
