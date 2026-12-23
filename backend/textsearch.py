"""本机关键词检索。不联网，不需要向量模型。

中文不按词典分词，用「单字 + 相邻两字」当关键词单位，对专有名词也能命中；英文和数字按整词。
排序用 BM25：词在这一节里出现得多、在别的节里出现得少，分就高。
"""
import hashlib
import json
import math
import re
from collections import Counter

_WORD = re.compile(r'[A-Za-z][A-Za-z0-9_\-]*|\d+(?:\.\d+)?')
_CJK = re.compile(r'[一-鿿]+')


def tokens(text):
    text = text.lower()
    out = _WORD.findall(text)
    for run in _CJK.findall(text):
        out.extend(run)
        out.extend(run[i:i+2] for i in range(len(run)-1))
    return out


class BM25:
    def __init__(self, texts, k1=1.5, b=0.75):
        self.k1, self.b = k1, b
        self.docs = [Counter(tokens(t)) for t in texts]
        self.lens = [sum(c.values()) for c in self.docs]
        self.avg = sum(self.lens)/max(len(self.lens),1)
        df = Counter()
        for c in self.docs:
            df.update(c.keys())
        n = len(self.docs)
        self.idf = {w:math.log(1+(n-f+0.5)/(f+0.5)) for w,f in df.items()}

    def rank(self, query):
        words = set(tokens(query))
        scores = []
        for i,c in enumerate(self.docs):
            total = 0.0
            for w in words:
                tf = c.get(w)
                if tf:
                    total += self.idf[w]*tf*(self.k1+1)/(tf+self.k1*(1-self.b+self.b*self.lens[i]/self.avg))
            scores.append((i,total))
        return sorted((x for x in scores if x[1]>0),key=lambda x:-x[1])


def tag_fraction(tags, wanted):
    """模型给的标签里有几成和这篇对得上。只用来加分，不排除任何资料。"""
    filled = [k for k in ('class','type','system') if wanted.get(k)]
    matched = [k for k in filled
               if (tags.get(k) in wanted[k] if k=='class' else set(tags.get(k) or []) & set(wanted[k]))]
    return len(matched)/max(1,len(filled))


def digest(obj):
    """资料版本的指纹。内容改一个字，指纹就变，旧出处就不会指到新内容上。"""
    raw = json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    return hashlib.sha256(raw).hexdigest()
