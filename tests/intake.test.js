import test from 'node:test'
import assert from 'node:assert/strict'
import { samples, parseUpload, check, blocks, diff, draftCard, cardProblems, library, updateDocument, addDocument } from '../src/intake.js'
import { suggestions } from '../src/documents.js'
import { createWorkspace } from '../src/workspace.js'

const file = key => { const s = samples.find(s => s.key === key); return parseUpload(s.name, s.text) }
const wait = ms => new Promise(r => setTimeout(r, ms))

test('样例资料卡都符合概述字数和分论点条数', () => {
  for (const s of samples.filter(s => s.card)) assert.deepEqual(cardProblems(s.card), [], s.name + s.card.summary.length)
})
test('只改排版判为内容一致，其余样例走各自关系', () => {
  const docs = library()
  assert.equal(check(file('same'), docs).relation, 'same')
  assert.deepEqual(['version', 'other', 'judge', 'distinct', 'contained', 'images'].map(k => blocks(check(file(k), docs))), [true, true, true, false, false, false])
  assert.equal(check(file('retry'), docs).relation, 'failed')
  assert.equal(check(file('retry'), docs, [], 2).relation, 'distinct')
})
test('自选文件：近似改稿停下，陌生资料放行，非 Markdown 与空文件拒绝', () => {
  const docs = library()
  const text = samples.find(s => s.key === 'version').text.replace('一年', '两年')
  assert.equal(check(parseUpload('我的.md', text), docs).relation, 'version')
  assert.equal(check(parseUpload('食谱.md', '# 番茄炒蛋\n## 步骤\n先把鸡蛋打散，热锅下油炒熟盛出，再炒番茄。'), docs).relation, 'unrelated')
  assert.throws(() => parseUpload('a.docx', '# x\ny'), /Markdown/)
  assert.throws(() => parseUpload('a.md', '# 只有标题'), /没有正文/)
  assert.equal(file('images').images.length, 2)
})
test('更新后只检索新版，旧回答仍能打开当时的原文', () => {
  const app = createWorkspace(), old = app.state.sessions[0].messages[0].refs[0]
  assert.equal(old.version, '2.1')
  const f = file('version')
  assert.deepEqual(diff(app.state.docs.find(d => d.id === 'attendance'), f).map(x => x.type), ['修改', '修改', '新增'])
  updateDocument(app.state, 'attendance', f, draftCard(f))
  app.send(suggestions[0])
  assert.equal(app.session.value.messages[0].refs.find(r => r.doc === 'attendance').version, '2.2')
  assert.equal(app.resolveHere(old).doc.status, '已被取代')
  assert.equal(app.listed.value.filter(d => d.id === 'attendance').length, 1)
  assert.equal(check(file('same'), app.state.docs, app.state.old).relation, 'outdated')
  app.reset()
  assert.equal(app.state.docs.find(d => d.id === 'attendance').version, '2.1')
})
test('别人上传的资料不能更新，只能另存', () => {
  const app = createWorkspace(), f = file('other')
  assert.throws(() => updateDocument(app.state, 'handoff', f, draftCard(f)), /周岚/)
  addDocument(app.state, f, draftCard(f), '修订稿')
  assert.equal(app.state.docs.filter(d => d.title === '甲院进修考勤补充规定').length, 2)
})
test('助手自己判断：本人旧版更新，读者不同另存，别人的先问', async () => {
  const run = async key => {
    const app = createWorkspace({ pace: 0 }); app.demo('agent:' + key)
    for (let i = 0; i < 60 && app.session.value.pending; i++) await wait(1)
    return [app, app.session.value.messages[0].upload]
  }
  let [app, up] = await run('version')
  assert.equal(up.result, 'updated'); assert.equal(app.state.old.length, 1)
  ;[app, up] = await run('judge')
  assert.equal(up.result, 'saved'); assert.equal(app.state.old.length, 0)
  ;[app, up] = await run('other')
  assert.equal(up.result, 'ask'); assert.equal(app.state.docs.length, 8)
  app.send('另存一份吧')
  for (let i = 0; i < 60 && app.session.value.pending; i++) await wait(1)
  assert.equal(up.result, 'saved'); assert.equal(app.state.docs.length, 9)
  ;[app, up] = await run('same')
  assert.equal(up.result, 'exists'); assert.equal(app.state.docs.length, 8)
  app = createWorkspace({ pace: 0 })
  app.uploadByAgent('上传', '短.md', '# 食堂\n午餐十一点半开始。')
  for (let i = 0; i < 60 && app.session.value.pending; i++) await wait(1)
  assert.equal(app.session.value.messages[0].upload.result, 'card'); assert.equal(app.state.docs.length, 8)
  ;[app, up] = await run('retry')
  assert.equal(up.result, 'saved')
})
test('撤回更新：恢复旧版参与检索，撤回的版本仍可打开，可再次更新', async () => {
  const app = createWorkspace(), f = file('version')
  const doc = updateDocument(app.state, 'attendance', f, draftCard(f))
  app.send(suggestions[0])
  const cited = app.session.value.messages[0].refs.find(r => r.doc === 'attendance')
  await app.undoUpdate(doc)
  assert.equal(app.restored(doc).version, '2.1')
  assert.equal(app.state.docs.find(d => d.id === 'attendance').status, '现行')
  assert.equal(app.resolveHere(cited).doc.status, '已撤回')
  assert.equal(app.state.old.length, 1)
  await assert.rejects(app.undoUpdate(doc), /不能撤回/)
  assert.equal(check(f, app.state.docs, app.state.old).relation, 'version')
  assert.equal(updateDocument(app.state, 'attendance', f, draftCard(f)).version, '2.3')
})
