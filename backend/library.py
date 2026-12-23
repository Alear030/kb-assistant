"""Query-only domain layer. All views come from one authorized, immutable library."""
import hashlib
import hmac
import json
import secrets
from collections import Counter
from urllib.parse import parse_qs, urlencode

from .coverage import assembled, norm, strings

FILTERS = {'class', 'type', 'system', 'customer', 'audience', 'status', 'stage', 'actor', 'origin', 'sensitive'}


def ensure(ok, reason):
    if not ok:
        raise ValueError(reason)


def fingerprint(text):
    return hashlib.sha256(text.encode()).hexdigest()


def has(values, term):
    return term in values if isinstance(values, list) else values == term


def identity(d):
    return dict(id=d['id'], name=d['name'], version=d.get('version'), status=d['status'],
                source_version=d['source_version'])


def section_card(s):
    return dict(id=s['id'], title=s['title'], path=s['path'], no=s['no'], length=len(s['text']),
                description=s.get('description') or s['title'], level=s.get('level', 1),
                parent_id=s.get('parent_id'), node_id=s.get('node_id'))


def split_end(text, start, stop, maximum, single):
    # Prefer whole paragraphs. Never silently skip whitespace or round a requested interval outwards.
    if single and start == 0 and stop == len(text):
        ensure(stop > 1, '这份资料仅有一个字，不能分段返回，请在网页查阅。')
        maximum = min(maximum, (stop + 1) // 2)
    end = min(start + maximum, stop)
    if end < stop:
        for separator in ('\n\n', '\n', '。'):
            point = text.rfind(separator, start, end)
            if point >= start and text[start:point + len(separator)].strip():
                return point + len(separator)
    return end


class Library:
    def __init__(self, docs, sections, engine, web='http://127.0.0.1:5187/', allowed=None):
        self.web = web.rstrip('/') + '/'
        self.engine = engine
        self.key = secrets.token_bytes(32)
        self.docs = {k:d for k,d in docs.items() if allowed is None or k in allowed}
        self.by = {k:[] for k in self.docs}
        self.secs = {}
        for k, s in sections.items():
            if s['doc'] not in self.docs:
                continue
            d = self.docs[s['doc']]
            ensure(k == s['id'] and d['id'] == s['doc'] and d['source_version'] == s['source_version']
                   and s['text'] and fingerprint(s['text']) == s['text_sha256'], '资料版本或正文校验失败')
            self.secs[k] = s
            self.by[s['doc']].append(s)
        for did, parts in self.by.items():
            parts.sort(key=lambda s:s['no'])
            ensure(parts and len(parts) == self.docs[did]['sections'], '目录与实际章节不符')

    def cursor(self, scope, *numbers):
        raw = '.'.join(map(str, numbers))
        msg = json.dumps([scope,raw], sort_keys=True, ensure_ascii=False).encode()
        return raw + '.' + hmac.digest(self.key, msg, 'sha256').hex()[:32]

    def unpack(self, scope, cursor, size=1):
        if cursor is None:
            return (0,) * size
        fields = cursor.split('.')
        ensure(len(fields) == size+1 and all(v.isascii() and v.isdecimal() and len(v)<15 for v in fields[:-1]),
               '翻页位置无效，请重新查询。')
        parts = tuple(map(int,fields[:-1]))
        ensure(cursor == self.cursor(scope, *parts), '翻页位置与本次条件或版本不一致，请重新查询。')
        return parts

    def eligible(self, filters):
        filters = {'status':'现行', **(filters or {})}
        ensure(set(filters) <= FILTERS and all(isinstance(v,str) and v.strip() for v in filters.values()),
               '筛选字段无效，每个字段请填一个明确值。')
        def match(d):
            for field, value in filters.items():
                if field == 'status' and value == '历史':
                    if d['status'] not in ('已被取代','作废','历史'):
                        return False
                elif not has(d['status'] if field == 'status' else d['card']['tags'].get(field), value):
                    return False
            return True
        return {k:d for k,d in self.docs.items() if match(d)}

    def coverage(self, filters):
        if (filters or {}).get('status','现行') != '现行' and all(d['status']=='现行' for d in self.docs.values()):
            return {'notice':'当前授权快照只包含现行资料，不能据此断定没有历史版本。'}
        return {}

    def resolve(self, doc, version=None, sid=None):
        pos = {}
        if doc.startswith(self.web + '#source?'):
            data = parse_qs(doc.split('#source?',1)[1], keep_blank_values=True)
            ensure(set(data) <= {'doc','source_version','sid','start','end'} and
                   all(len(v)==1 and v[0] for v in data.values()) and {'doc','source_version'} <= data.keys(),
                   '原文链接无效，请使用知识库给出的完整链接。')
            pos = {k:v[0] for k,v in data.items()}
            doc = pos['doc']
            ensure(version is None or version == pos['source_version'], '原件版本与链接冲突。')
            version = pos['source_version']
            ensure(not sid or not pos.get('sid') or pos['sid']==sid, '章节与链接冲突。')
            sid = pos.get('sid',sid)
        elif doc not in self.docs and doc in self.secs:
            # 章节 ID 本身就能确定资料；库里只有现行章节，返回值照样带原件指纹
            s = self.secs[doc]
            ensure(sid is None or sid == doc, '章节与资料一栏的章节 ID 冲突。')
            doc,sid = s['doc'],s['id']
        elif doc not in self.docs and sid in self.secs and sid.rsplit('#',1)[0] == doc:
            doc = self.secs[sid]['doc']  # 资料 ID 带了章节 ID 里的版本尾巴
        d = self.docs.get(doc)
        ensure(d, '资料不可见或不存在。')
        ensure(version is None or version == d['source_version'], '原件版本已变化，请核对资料卡。')
        s = self.secs.get(sid)
        if sid is not None:
            ensure(s and s['doc']==doc, '章节不存在或不属于该资料。')
        if 'start' in pos or 'end' in pos:
            ensure(s and all(pos.get(k,'').isascii() and pos[k].isdecimal() for k in ('start','end')),
                   '原文链接缺少有效区间。')
            pos.update(start=int(pos['start']), end=int(pos['end']))
            ensure(0 <= pos['start'] < pos['end'] <= len(s['text']), '原文链接区间过期。')
        return d, s, pos

    def link(self, d, s=None, start=None, end=None):
        params = dict(doc=d['id'],source_version=d['source_version'])
        if s:
            params.update(sid=s['id'])
        if start is not None:
            params.update(start=start,end=end)
        return self.web + '#source?' + urlencode(params)

    def describe(self, d, parts, full=False):
        sections = [section_card(s) for s in parts]
        if not full:
            for item in sections:
                for key in ('parent_id','node_id','level'):
                    item.pop(key)
                item['confidence'] = dict(state='uncalibrated',score=None,level=None)
        tags = {k:v for k,v in d['card']['tags'].items() if k in FILTERS}
        result = dict(**identity(d), tags=tags, summary=d['card']['summary'], sections=sections)
        if full:
            result.update(points=d['card']['points'], link=self.link(d))
        # Metadata may itself repeat the entire body of very short documents.
        body = ''.join(norm(x['text']) for x in self.by[d['id']])
        def covers():
            fragments = list(filter(None,strings([result['name'],tags,result['summary'],result.get('points'),
                [[s['title'],s['path'],s['description']] for s in sections]])))
            return body and (body in ''.join(fragments) or assembled(body,fragments))
        if covers():
            result.update(summary=None, summary_withheld='卡片字段合计覆盖全文')
            if full and covers():
                result.update(points=[], points_withheld='卡片字段合计覆盖全文')
            if covers():
                for s in sections:
                    s.update(description=None, path=[], title='第'+str(s['no'])+'节')
                ensure(not covers(), '元数据覆盖全文，请在网页查看。')
        return result

    def card(self, doc, version=None):
        d,_,_ = self.resolve(doc,version)
        return self.describe(d, self.by[d['id']], True)

    def list_docs(self, filters=None, limit=20, cursor=None, group_by=None):
        scope = ['list',filters,group_by]
        offset, = self.unpack(scope,cursor)
        docs = self.eligible(filters)
        if group_by:
            counts = Counter()
            for d in docs.values():
                values = d['card']['tags'].get(group_by) or []
                counts.update(set(values if isinstance(values,list) else [values]) or {'未标注'})
            items = [dict(value=k,count=v) for k,v in sorted(counts.items())]
        else:
            # 上传过的排在前面，带上传人和日期；快照资料保持原样
            items = [dict(identity(docs[k]),**{f:docs[k][f] for f in ('owner','updated','note') if docs[k].get(f)})
                     for k in sorted(docs,key=lambda k:(not docs[k].get('owner'),k))]
        page_end = offset+limit
        return dict(**self.coverage(filters),total=len(docs),group_by=group_by,
                    next=self.cursor(scope,page_end) if page_end<len(items) else None,items=items[offset:page_end])

    async def search(self, query, goal, keywords, tags, filters, limit):
        ensure(query.strip() and goal.strip() and keywords and all(k.strip() for k in keywords),
               '请提供原始问题、检索目标和有效关键词。')
        tags = tags or {}
        ensure(set(tags) <= {'class','type','system'} and all(all(x.strip() for x in v) for v in tags.values()),
               '加分标签仅支持 class、type、system 字符串数组。')
        docs = self.eligible(filters)
        secs = {k:s for k,s in self.secs.items() if s['doc'] in docs}
        order = await self.engine.order(docs,secs,query,goal,keywords,tags) if docs else {}
        return dict(engine=self.engine.name, **self.coverage(filters), items=[self.describe(docs[k],[secs[s] for s in order[k]])
                                                   for k in list(order)[:limit]])

    def find(self, doc, text, version=None, limit=10, cursor=None):
        ensure(text.strip(), '查找内容不能为空。')
        d,_,_ = self.resolve(doc,version)
        scope = ['find',d['id'],d['source_version'],text]
        offset, = self.unpack(scope,cursor)
        total,items = 0,[]
        parts = self.by[d['id']]
        spans = {}
        for s in parts:
            raw = s['text']
            at = raw.find(text)
            while at != -1:
                if offset <= total < offset+limit:
                    end = at + len(text)
                    left,right = max(at-24,0),min(end+24,len(raw))
                    # Never echo a long input phrase as unlimited context.
                    if right-left>120:
                        right = left+120
                    spans.setdefault(s['id'],[]).append((left,right))
                    items.append(dict(sid=s['id'],title=s['title'],start=at,end=end,
                                      link=self.link(d,s,at,end),context=raw[left:right]))
                total += 1
                at = raw.find(text,at+1)
        def whole(s):
            end = 0
            for a,b in spans.get(s['id'],[]):
                if a > end:
                    return False
                end = max(b,end)
            return end == len(s['text'])
        if items and all(whole(s) for s in parts):
            for hit in items:
                hit.update(context=None, context_withheld='本页片段合计覆盖全文，请按位置读取')
        return dict(doc=d['id'],source_version=d['source_version'],name=d['name'],version=d.get('version'),
                    total=total,next=self.cursor(scope,offset+limit) if total>offset+limit else None,items=items)

    def read(self, doc, version=None, sid=None, start=None, end=None, cursor=None, maximum=6000):
        d,s,pos = self.resolve(doc,version,sid)
        ensure(s, '请提供章节链接，或文档 ID 及章节 ID。')
        raw = s['text']
        scope = ['read',d['id'],d['source_version'],s['id']]
        if cursor is not None:
            ensure(start is end is None, '续读时不要另设区间。')
            first,stop = self.unpack(scope,cursor,2)
        elif start is end is None:
            first,stop = pos.get('start',0),pos.get('end',len(raw))
        else:
            first,stop = 0 if start is None else start,len(raw) if end is None else end
        ensure(0<=first<stop<=len(raw), '节内范围无效，请核对目录 length。')
        last = split_end(raw,first,stop,maximum,len(self.by[d['id']])==1)
        return dict(doc=d['id'],source_version=d['source_version'],sid=s['id'],start=first,end=last,
                    next=self.cursor(scope,last,stop) if last<stop else None,link=self.link(d,s,first,last),
                    name=d['name'],version=d.get('version'),title=s['title'],path=s['path'],text=raw[first:last])

    def reader(self, doc, version):
        """Human reader only. Never registered with the model or returned by page_observe."""
        d,_,_ = self.resolve(doc,version)
        tags = d['card']['tags']
        scope = tags.get('customer') or tags.get('system') or []
        return dict(id=d['id'],title=d['name'],scope='、'.join(scope) if isinstance(scope,list) else scope,
                    source_version=d['source_version'],version=d.get('version'),status=d['status'],
                    sections=[dict(sid=s['id'],number=s['no'],title=s['title'],text=s['text'])
                              for s in self.by[d['id']]])
