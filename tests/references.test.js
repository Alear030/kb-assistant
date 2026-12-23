import test from 'node:test'
import assert from 'node:assert/strict'
import {answerBlocks} from '../src/answerBlocks.js'
import {parseSource, toAnchor, toReference, answerParts, locatePhrase} from '../src/references.js'

const origin = 'http://127.0.0.1:5187'
const doc = { id:'d',version:'1',source_version:'p',sections:[{sid:'s',text:'😀提交销假申请，提交销假申请。'}] }
const link = origin+'/#source?doc=d&source_version=p&sid=s&start=8&end=14'

test('工具答案表格、引用与不可信 HTML 保持可查阅文本',()=>{
  const blocks = answerBlocks('## 对照\n| 规则 | 甲院 |\n|---|---|\n| 交接 | **需要** |\n> 说明\n> [原文]('+link+')\n<script>bad()</script>')
  assert.deepEqual(blocks.map(b=>b.tag),['h3','table','blockquote','p'])
  assert.deepEqual(blocks[1].rows,[['交接','**需要**']])
  assert.equal(answerParts(blocks[2].text,origin).find(p=>p.link).link,link)
  assert.equal(blocks[3].text,'<script>bad()</script>')
})

test('外部原句链接和 D选区之间保留 Unicode 位置和版本',()=>{
  const ref = parseSource(link,origin)
  const a = toAnchor(doc,ref)
  assert.equal(doc.sections[0].text.slice(a.start,a.end),'提交销假申请')
  assert.equal(a.start,9)
  assert.deepEqual(toReference(doc,a),ref)
  assert.throws(()=>toAnchor({...doc,source_version:'new'},ref))
  assert.throws(()=>toAnchor(doc,{...ref,end:99}))
  assert.throws(()=>parseSource(link+'&start=1',origin))
  assert.throws(()=>parseSource(link.replace(origin,'https://example.com'),origin))
})

test('只允许站内原文链接，Markdown 与裸链均可打开',()=>{
  const parts=answerParts('[原文]('+link+')。另见 '+link+'。 [外链](https://example.com)',origin)
  assert.deepEqual(parts.filter(p=>p.link).map(p=>p.link),[link,link])
})

test('原文文字精确匹配，不盲选重复原句',()=>{
  assert.throws(()=>locatePhrase(doc,'s','提交销假申请'),/多个位置/)
  assert.throws(()=>locatePhrase(doc,'s','未知'),/未找到/)
  assert.equal(locatePhrase(doc,'s','提交销假申请。').start,8)
  const target={...doc,sections:[{sid:'s',text:'学员提前返岗需要联系科室教学秘书，提交销假申请。'}]}
  const pos=toAnchor(target,locatePhrase(target,'s','提交销假申请'))
  assert.equal(target.sections[0].text.slice(pos.start,pos.end),'提交销假申请')
})
