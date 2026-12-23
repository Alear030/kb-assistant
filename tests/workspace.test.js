import test from 'node:test'
import assert from 'node:assert/strict'
import { documents, suggestions, localDocument } from '../src/documents.js'
import { locate, resolve, anchor } from '../src/locate.js'
import { createWorkspace } from '../src/workspace.js'

const ids = (question, context) => locate(question, documents, context).map(a => a.sid)

test('示例语料仅含可单独引用的结构化章节', () => {
  const ids = new Set()
  for (const d of documents) for (const s of d.sections) {
    assert.ok(!ids.has(s.sid))
    ids.add(s.sid)
    assert.equal(resolve(documents, anchor(d, s)).text, s.text)
  }
})
test('从原文找出不同范围的依据，分别指定适用范围时不混用', () => {
  assert.deepEqual(ids(suggestions[0]), ['attendance-2', 'handoff-2'])
  assert.deepEqual(ids('甲院学员提前返岗怎么处理'), ['handoff-5'])
  assert.deepEqual(ids('标准版提前返岗怎么处理'), ['attendance-3'])
  assert.deepEqual(ids(suggestions[2]), ['signin-2', 'onsite-2'])
})
test('只有明确问题才返回结果，跨主题不挪用上一条', () => {
  const prior = locate(suggestions[0], documents)[0]
  assert.deepEqual(ids('星际旅行怎么报销？', { prior }), [])
  assert.deepEqual(ids('火星的供氧要求'), [])
  assert.deepEqual(ids('，？'), [])
  assert.equal(ids('补签要在几天内办')[0], 'makeup-3')
  assert.deepEqual(new Set(ids(suggestions[1])), new Set(['makeup-2', 'makeup-3']))
})
test('临时文档的后半段也可定位，使用真实字符区间', () => {
  const d = localDocument('规范.md', '# 准备\n' + '常规操作。'.repeat(310) + '下班前交回蓝色凭证。\n# 复核\n次日核对。', 'local')
  const [a] = locate('蓝色凭证何时交回', [d])
  assert.ok(a.start > 700)
  assert.equal(resolve([d], a).text, '下班前交回蓝色凭证。')
  assert.throws(() => localDocument('空.md','# 目录','empty'))
  assert.throws(() => localDocument('坏.txt','\0','bad'))
})
test('同名标题、重复原句也能锁定到第二次出现的位置', () => {
  const d = localDocument('规则.md','# 值班\n甲班。\n# 值班\n白班。夜班。白班。','doc')
  const a = anchor(d,d.sections[1],6,9)
  assert.equal(resolve([d],a).text,'白班。')
  for (const bad of [{version:'2'}, {doc:'b'}, {sid:'x'}, {start:-1}, {end:55}, {end:6}, {start:1.1}])
    assert.equal(resolve([d],{...a,...bad}),null)
})
test('引用后换文档，追问及点击历史引用仍保留原版原句', () => {
  const app=createWorkspace()
  app.send(suggestions[0])
  const [a,b]=app.session.value.messages[0].refs
  const s=app.resolveHere(a).section
  const start=s.text.indexOf('假期覆盖')
  const quote={...a,start,end:start+13}
  app.cite(quote)
  app.showSource(b)
  app.send('这条在甲院也适用吗？')
  const next=app.session.value.messages[1]
  assert.ok(next.refs.some(r=>r.sid==='handoff-2'))
  assert.equal(app.excerpt.value,null)
  app.showSource(next.quote)
  assert.equal(app.location.value.doc.id,a.doc)
  assert.equal(app.location.value.text,'假期覆盖的排班时段免于打卡')
  assert.equal(app.showSource({...b,version:'不存在'}),false)
  assert.equal(app.location.value.doc.id,a.doc)
})
test('指定范围缺少补签规定时不返回销假流程或直接沿用标准版', () => {
  const [quote]=locate(suggestions[1],documents)
  assert.deepEqual(ids('这条在甲院也适用吗？',{quote}),[])
  assert.deepEqual(ids('甲院补签如何申请'),[])
  assert.deepEqual(ids('在甲院忘打卡了，如何补签'),[])
  // 明确要求两边的，保留找到的那一边，同时把缺少的范围单独提示。
  const app=createWorkspace()
  app.cite(quote)
  app.send('甲院补签和标准版有什么区别？')
  const answer=app.session.value.messages[0]
  assert.deepEqual(answer.missing,['甲院'])
  assert.ok(answer.refs.length > 0 && answer.refs.every(r=>r.doc==='makeup'))
})
test('会话切换隔离引用、输入、选中原文和临时文件', () => {
  const app=createWorkspace()
  assert.equal(app.send('  '),false)
  app.send(suggestions[0])
  const first=app.session.value
  const a=first.messages[0].refs[0]
  app.showSource(a)
  app.cite(a)
  first.input='未发送的问题'
  app.importText('校车.txt','校车在北门发车。')
  assert.equal(app.resolveHere(a),null)
  app.send('校车在哪里发车')
  assert.equal(app.session.value.messages[0].refs.length,1)
  app.newChat()
  assert.equal(app.excerpt.value,null)
  app.send('校车在哪里发车')
  assert.equal(app.session.value.messages[0].refs.length,0)
  app.switchTo(first)
  assert.equal(app.excerpt.value.doc.id,a.doc)
  assert.equal(app.session.value.input,'未发送的问题')
  assert.equal(app.session.value.messages.length,1)
})
test('示例和本地资料使用同一只读路径，引用和追问不改动正文', () => {
  const app = createWorkspace()
  function checkDocument(doc) {
    app.showDocument(doc)
    const original = app.location.value.text
    const ref = app.session.value.target
    assert.ok(app.cite(ref))
    assert.ok(app.send('这段还有哪些相关规定？'))
    app.closeSource()
    app.showSource(app.session.value.messages.at(-1).quote)
    assert.equal(app.location.value.text, original)
  }
  for (const doc of documents) checkDocument(doc)
  app.importText('说明.md', '# 适用范围\n在岗人员。')
  checkDocument(app.session.value.file)
})

test('演示步骤独立于当前会话', () => {
  const app=createWorkspace()
  app.send('甲院请假')
  const current=app.session.value
  app.demo('quote')
  assert.ok(app.excerpt.value)
  assert.ok(app.session.value.input)
  app.switchTo(current)
  assert.equal(app.session.value.messages[0].question,'甲院请假')
  assert.equal(app.excerpt.value,null)
})

test('删除当前会话不触发自动保留，撤销时恢复引用、选中原文和未发输入', () => {
  const app = createWorkspace()
  app.demo('quote')
  const old = app.session.value
  const original = app.state.sessions.map(s => s.id)
  app.removeSession(old.id)
  assert.deepEqual(app.state.sessions.map(s => s.id), original.slice(1))
  assert.equal(app.session.value.messages.length, 0)
  assert.equal(app.location.value, null)
  assert.equal(app.excerpt.value, null)
  app.undoRemoval()
  assert.deepEqual(app.state.sessions.map(s => s.id), original)
  assert.equal(app.session.value, old)
  assert.ok(app.excerpt.value.text)
  assert.ok(app.session.value.input)
  assert.ok(app.location.value)
})

test('同名会话按编号删除，其他对话和已定位原文不受影响', () => {
  const app = createWorkspace()
  app.demo('read')
  const current = app.session.value
  const other = app.state.sessions.find(s => s.title === current.title && s.id !== current.id)
  const a = current.target
  const original = app.location.value.text
  current.input = '未发送'
  app.removeSession(other.id)
  assert.equal(app.state.sessions.includes(other), false)
  assert.equal(app.session.value, current)
  assert.equal(current.input, '未发送')
  assert.equal(current.target, a)
  assert.equal(app.location.value.text, original)
  app.removeSession(other.id)
  assert.equal(app.state.removed.length,1)
  app.forgetRemovals()
  app.undoRemoval()
  assert.equal(app.state.sessions.includes(other), false)
})

test('连续删除至空后一起撤销，不覆盖新对话输入；重置后不能再撤销', () => {
  const app = createWorkspace()
  app.switchTo(app.state.sessions[0])
  const ids = app.state.sessions.map(s=>s.id)
  for (const i of [1,0,2]) app.removeSession(ids[i])
  assert.equal(app.state.sessions.length, 0)
  const fresh = app.session.value
  fresh.input = '新写的内容'
  app.undoRemoval()
  assert.deepEqual(app.state.sessions.map(s=>s.id),ids)
  assert.equal(app.session.value,fresh)
  assert.equal(fresh.input,'新写的内容')
  app.removeSession(ids[1])
  app.reset()
  app.undoRemoval()
  assert.equal(app.state.sessions.length,3)
  assert.ok(app.state.sessions.every(s=>!ids.includes(s.id)))
})
