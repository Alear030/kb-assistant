import test from 'node:test'
import assert from 'node:assert/strict'
import { sourceRuns, readableText, citationLabel } from '../src/sourceText.js'
import { locatePhrase, toAnchor, toReference } from '../src/references.js'

test('隐藏格式符仍可回到完全相同的原件范围',()=>{
  const text='> 🏷 在**参加名单**中点`签到`。\n- **撤销**时点重置。\n---'
  assert.equal(sourceRuns(text).map(x=>x.text).join(''),text)
  assert.equal(readableText(text,text.indexOf('在'),text.indexOf('单')+1),'在参加名单')
  assert.equal(readableText(text,text.indexOf('参'),text.indexOf('中')+1),'参加名单中')
  assert.equal(readableText(text),'🏷 在参加名单中点签到。\n撤销时点重置。\n')
  const doc={id:'a',source_version:'v',sections:[{sid:'s',text}]}
  for (const phrase of ['在参加名单中点签到。','参加名单中点签到','**参加名单**','签到']) {
    const ref=locatePhrase(doc,'s',phrase)
    const a=toAnchor(doc,ref)
    assert.deepEqual(toReference(doc,a),ref)
    assert.equal(text.slice(a.start,a.end).replace(/\*\*|`/g,''),phrase.replace(/\*\*|`/g,''))
  }
  assert.throws(()=>locatePhrase({...doc,sections:[{sid:'s',text:'点签到，点**签到**'}]},'s','点签到'),/多个位置/)
})
test('未标版本不留空前缀，业务版本与原件指纹分开',()=>{
  assert.equal(citationLabel({source_version:'hash'},{number:2}),'§2')
  for(const version of ['v1.2','1.2']) assert.equal(citationLabel({version},{number:2}),'v1.2 · §2')
  assert.equal(readableText('2 * 4；**未闭合；`**代码**`'),'2 * 4；**未闭合；**代码**')
})
