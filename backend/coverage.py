"""判断一组短字段拼起来是不是等于把正文原样给出去了。

搜索只返回资料卡，不返回正文。但很短的资料，标题加概述可能就是全文，这里用来发现这种情况。
"""
import re
import unicodedata


def norm(text):
    return re.sub(r'[\W_]+','',unicodedata.normalize('NFKC',text).casefold())


def strings(value):
    if isinstance(value,dict):
        for v in value.values():
            yield from strings(v)
    elif isinstance(value,list):
        for v in value:
            yield from strings(v)
    elif isinstance(value,str):
        yield norm(value)


def assembled(text, fragments):
    pieces = set(v for v in fragments if v and v in text)
    if not pieces or sum(map(len,pieces)) < len(text):
        return False
    reachable = {0}
    for pos in range(len(text)):
        if pos in reachable:
            reachable.update(pos+len(v) for v in pieces if text.startswith(v,pos))
    return len(text) in reachable
