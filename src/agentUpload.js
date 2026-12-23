// 助手上传的演示过程。工具返回事实和依据，决定写在助手的话里。
import { ME, RELATION, addDocument, blocks, cardProblems, check, diff, draftCard, samples, updateDocument } from './intake.js'

const wait = ms => new Promise(done => setTimeout(done, ms))

export function startUpload(ctx, session, question, file) {
  const upload = { file, steps: [], result: '', target: null, relation: '' }
  session.title = '上传 ' + file.title.slice(0, 20)
  session.messages.push({ question, quotes: [], refs: [], missing: [], upload })
  session.input = ''
  session.pending = true
  session.problem = ''
  ctx.retain(session)
  return run(ctx, session, session.messages.at(-1).upload)
}

function open(ctx, session) {
  const epoch = ctx.state.epoch
  const alive = () => epoch === ctx.state.epoch
  async function tool(up, name, input, ms, work) {
    up.steps.push({ tool: name, input, state: 'running' })
    const step = up.steps.at(-1)
    await wait(ms * ctx.pace)
    if (!alive()) return null
    const out = work()
    Object.assign(step, { state: out.warn ? 'stopped' : 'done', output: out.text, rows: out.rows })
    return out
  }
  return { alive, tool, say: (up, text) => up.steps.push({ say: text }), end: () => { session.pending = false; if (ctx.state.current.id !== session.id) session.unread = true } }
}

const link = doc => ({ doc: doc.id, version: doc.version })

async function save(ctx, session, up, note) {
  const { tool, say, alive, end } = open(ctx, session)
  await tool(up, '另存资料', note ? '区别：' + note : up.file.title, 700, () => {
    const doc = addDocument(ctx.state, up.file, draftCard(up.file), note)
    up.target = link(doc)
    return { text: '已入库，切分 ' + doc.sections.length + ' 节' }
  })
  if (!alive()) return
  up.result = 'saved'
  say(up, '已另存为一份独立资料，原来那篇没有改动。现在可以检索到。')
  end()
}

async function run(ctx, session, up) {
  const { alive, tool, say, end } = open(ctx, session)
  const { state } = ctx, file = up.file
  const card = draftCard(file)
  const lacking = cardProblems(card)
  if (lacking.length) {
    await tool(up, '上传资料', file.name, 700, () => ({ warn: true, text: '未入库：资料卡不符合要求', rows: [['需要补充', lacking.join('；')]] }))
    if (!alive()) return
    up.result = 'card'
    say(up, '资料还没有入库。请补全资料卡后再上传。')
    return end()
  }
  let verdict
  for (const attempt of [1, 2]) {
    const out = await tool(up, '上传资料', `${file.name} · 资料卡：${card.class} / ${card.types.join('、')}，概述 ${card.summary.length} 字，分论点 ${card.points.length} 条`, 1300, () => {
      verdict = check(file, state.docs, state.old, attempt)
      const doc = state.docs.find(d => d.id === verdict.target)
      if (verdict.relation === 'failed') return { warn: true, text: '未入库：查重没有返回结果，可以重试' }
      if (!blocks(verdict)) {
        const added = addDocument(state, file, card)
        up.target = link(added)
        return { text: '已入库，切分 ' + added.sections.length + ' 节', rows: doc ? [['相似资料', doc.title], ['关系', RELATION[verdict.relation]]] : undefined }
      }
      const changes = diff(doc, file)
      return { warn: true, text: '未入库：库里已有相近资料', rows: [
        ['相似资料', `${doc.title} v${doc.version}`], ['上传人', `${doc.owner} · ${doc.department}`],
        ['关系', RELATION[verdict.relation] + (verdict.p < 1 ? `，把握 ${Math.round(verdict.p * 100)}%` : '')],
        ...(changes.length && verdict.relation === 'version' ? [['不同之处', changes.map(c => c.type + '「' + c.title + '」').join('、')]] : []),
        ['更新权限', doc.owner === ME ? '有，本人上传' : '无，非本人上传']
      ] }
    })
    if (!alive() || !out) return
    if (verdict.relation !== 'failed') break
    say(up, '查重没有返回结果，我再试一次。')
  }
  up.relation = verdict.relation
  const doc = state.docs.find(d => d.id === verdict.target)
  if (verdict.relation === 'same' || verdict.relation === 'outdated') {
    up.target = link(doc)
    up.result = 'exists'
    say(up, verdict.relation === 'same' ? '这份资料和库里已有的那篇内容一致，只有排版不同，不用再传。'
      : `这份内容和 v${verdict.version} 一致，库里已经更新到 v${doc.version}，没有上传旧版。`)
    return end()
  }
  if (!blocks(verdict)) {
    up.result = 'saved'
    if (file.images.length) say(up, `文中 ${file.images.length} 张图片用的是本机路径（${file.images.map(i => i.alt).join('、')}），入库后看不到。补上可访问的图片地址后，再上传新版。`)
    if (file.plain) say(up, '全文没有标题，只能作为一节入库，检索时定位不到具体章节。')
    say(up, verdict.relation === 'contained' ? `已入库。《${doc.title}》里也收录了这部分内容，以后修改时两篇要一起改。`
      : doc ? `已入库。它和《${doc.title}》写法相近，但讲的不是同一件事，两篇都保留。` : '已入库，现在可以检索到。')
    return end()
  }
  const plan = samples.find(s => s.name === file.name)?.agent
  if (plan?.action === 'save') {
    say(up, plan.reason)
    return save(ctx, session, up, plan.note)
  }
  if (doc.owner !== ME) {
    up.target = link(doc)
    up.result = 'ask'
    say(up, `库里的《${doc.title}》是${doc.owner}上传的，这份看起来是它的修订稿。我没有权限替换，直接另存会让同一条规定出现两个版本。你想怎么处理？`)
    return end()
  }
  const changes = diff(doc, file)
  say(up, `这是你之前上传的那篇的修订稿，${changes.map(c => c.type + '了「' + c.title + '」').join('，')}，其余内容没有变，我来更新它。`)
  await tool(up, '更新资料', `${doc.title} v${doc.version} → v${file.version}`, 900, () => {
    const next = updateDocument(state, doc.id, file, card)
    up.target = link(next)
    return { text: `已更新到 v${next.version}，v${doc.version} 保留供旧引用查看` }
  })
  if (!alive()) return
  up.result = 'updated'
  say(up, '更新完成。之后的检索使用新版，之前回答里的引用仍打开当时的版本。')
  end()
}

/** 助手问人之后的答复。没听懂时返回 false，按普通提问处理。 */
export function answerUpload(ctx, session, up, text) {
  const stop = /不传|不用|取消|算了|先别|不上传/.test(text)
  if (!stop && !/另存|单独|存一份|保留两份/.test(text)) return false
  up.steps.push({ reply: text })
  if (stop) {
    up.result = 'cancelled'
    up.steps.push({ say: '好的，没有上传。需要更新时可以把修订稿交给上传人。' })
    return true
  }
  session.pending = true
  up.result = ''
  save(ctx, session, up, '修订稿，待上传人合并到原资料')
  return true
}
