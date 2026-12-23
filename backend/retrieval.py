"""资料从哪来、怎么排序。换成自己的资料库，改这一个文件就够。

library() 返回 Library，查阅服务只认它。要换检索方式，实现一个带 name 和 order() 的类：
order() 按相关度返回 {文档 ID: [命中的章节 ID，最多 3 个]}，先后就是排名。
"""
import json
from pathlib import Path
import subprocess

from .library import Library, fingerprint
from .textsearch import BM25, digest, tag_fraction

PROJECT = Path(__file__).resolve().parents[1]
DATA = PROJECT/'data'


def examples():
    """网页离线演示用的 8 份虚构资料，加 1 份已被取代的旧版。"""
    raw = subprocess.check_output(['node','--input-type=module','-e',
        "import {documents} from './src/documents.js';process.stdout.write(JSON.stringify(documents))"],cwd=PROJECT)
    docs,secs = {},{}
    items = json.loads(raw)
    items.append(dict(id='attendance-archive',title='进修学员考勤管理规范（历史演示）',scope='标准版',
                      version='1.0',status='已被取代',sections=[dict(sid='old-attendance-1',number=1,
                      title='打卡时间',text='旧版按天记录考勤。此项已由分时段规则替代。')]))
    for item in items:
        did,parts = item['id'],item['sections']
        version = digest(item)
        status = item.get('status','现行')
        tags = {'class':'产品项目','type':['操作说明'],'customer':[item['scope']],
                'system':['进修系统'],'status':status,'audience':['产品','开发','测试']}
        titles = [s['title'] for s in parts]
        docs[did] = dict(id=did,name=item['title'],status=status,source_version=version,sections=len(parts),
                         version=item['version'],card=dict(tags=tags,summary='涉及'+'、'.join(titles),points=titles))
        for s in parts:
            secs[s['sid']] = dict(id=s['sid'],doc=did,no=s['number'],path=[],title=s['title'],text=s['text'],
                                  text_sha256=fingerprint(s['text']),source_version=version)
    return docs,secs


class ExampleSearch:
    name = '示例库 · BM25'

    async def order(self, docs, secs, query, goal, keywords, tags):
        parts = list(secs.values())
        bm = BM25([docs[s['doc']]['name']+' '+s['title']+' '+s['text'] for s in parts])
        def score(pair):
            s = parts[pair[0]]
            return pair[1]*(1+.25*tag_fraction(docs[s['doc']]['card']['tags'],tags))
        out = {}
        for i,_ in sorted(bm.rank(' '.join(keywords)),key=score,reverse=True):
            group = out.setdefault(parts[i]['doc'],[])
            if len(group)<3:
                group.append(parts[i]['id'])
        return out


async def library(web, allowed=None):
    docs,secs = examples()
    return Library(docs,secs,ExampleSearch(),web,allowed)
