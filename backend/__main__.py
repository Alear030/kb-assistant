"""一条命令起整套：先起查阅服务，连得上了再起网页后端。python -m backend"""
import argparse
import os
import subprocess
import sys
import time

import httpx
import uvicorn


def main():
    parser = argparse.ArgumentParser(prog='python -m backend')
    parser.add_argument('--port',type=int,default=5198,help='网页端口')
    parser.add_argument('--mcp-port',type=int,default=5199,help='查阅服务端口')
    args = parser.parse_args()
    # 有的 Windows 终端不是 UTF-8，输出中文不能因此报错退出
    sys.stdout.reconfigure(encoding='utf-8',errors='replace')
    from .webapp import PROJECT, application
    if not (PROJECT/'dist/index.html').exists():
        raise SystemExit('还没有构建网页。请先执行 npm ci 和 npm run build')
    service = subprocess.Popen([sys.executable,'-m','backend.service','--port',str(args.mcp_port),
                                '--web',f'http://127.0.0.1:{args.port}/'],cwd=PROJECT,
                               env={**os.environ,'PYTHONIOENCODING':'utf-8'})
    try:
        for _ in range(60):
            if service.poll() is not None:
                raise SystemExit('查阅服务没有起来，原因见上面的输出。')
            try:
                # 设了 KB_TOKEN 时这里会得到 403，同样说明服务已经在听
                httpx.get(f'http://127.0.0.1:{args.mcp_port}/status',timeout=1,trust_env=False)
                break
            except httpx.HTTPError:
                time.sleep(.5)
        else:
            raise SystemExit('查阅服务 30 秒内没有起来。')
        print(f'知识库助手：http://127.0.0.1:{args.port}',flush=True)
        uvicorn.run(application(args.mcp_port,web_port=args.port),host='127.0.0.1',port=args.port,
                    timeout_graceful_shutdown=3,access_log=False)
    finally:
        service.terminate()


if __name__=='__main__':
    main()
