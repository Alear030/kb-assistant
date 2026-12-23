"""只监听本机的 MCP 查阅服务。一个进程对应一个资料库和一个固定的可见范围。"""
import argparse
import asyncio
import hmac
import logging
import os

import uvicorn
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from .protocol import create_mcp
from .retrieval import library, DATA


class Access:
    def __init__(self, app, key):
        self.app = app
        self.key = key

    async def __call__(self, scope, receive, send):
        if scope['type']=='http':
            req = Request(scope)
            if (req.headers.get('origin') or
                (self.key and not hmac.compare_digest(req.headers.get('authorization','').encode(),
                                                      ('Bearer '+self.key).encode()))):
                return await JSONResponse({'error':'无权访问'},403)(scope,receive,send)
        await self.app(scope,receive,send)


def serve(store, port, key):
    mcp = create_mcp(store,port)
    app = mcp.streamable_http_app()

    async def reader(req):
        try:
            payload = await req.json()
            doc,version = payload['doc'],payload['source_version']
            if not isinstance(doc,str) or not isinstance(version,str) or not version or doc not in store.docs:
                raise ValueError('资料不可见或版本无效。')
            return JSONResponse(store.reader(doc,version),headers={'Cache-Control':'no-store'})
        except (ValueError,KeyError,TypeError):
            return JSONResponse({'error':'原件版本已变化或资料不可见，请重新核对。'},409)

    async def status(req):
        return JSONResponse({'engine':store.engine.name,'library':getattr(store,'profile','demo'),'ok':True})

    app.routes.extend([Route('/reader',reader,methods=['POST']),Route('/status',status)])
    app.add_middleware(Access,key=key)
    app.add_middleware(TrustedHostMiddleware,allowed_hosts=['127.0.0.1','localhost'])
    return app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--web',default='http://127.0.0.1:5198/',help='网页地址，出处链接用它拼')
    parser.add_argument('--allow-doc',action='append')
    parser.add_argument('--port',type=int,default=5199)
    args = parser.parse_args()
    key = os.getenv('KB_TOKEN')
    DATA.mkdir(exist_ok=True,parents=True)
    calls = logging.getLogger('kb.calls')
    calls.setLevel(logging.INFO)
    handler = logging.FileHandler(DATA/'mcp.log',encoding='utf-8')
    handler.setFormatter(logging.Formatter('%(asctime)s %(message)s'))
    calls.addHandler(handler)
    store = asyncio.run(library(args.web,args.allow_doc))
    print(f'{store.engine.name}: {len(store.docs)} / {len(store.secs)}',flush=True)
    uvicorn.run(serve(store,args.port,key),host='127.0.0.1',port=args.port,access_log=False)


if __name__=='__main__':
    main()
