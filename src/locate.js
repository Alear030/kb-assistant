// 本地摘录器只为交互验证服务。它不会取用实验台的标注、排名或答案。
export function anchor(doc, section, start = 0, end = section.text.length) {
  return { doc: doc.id, version: doc.version, sid: section.sid, start, end, ...(doc.source_version ? {source_version:doc.source_version} : {}) }
}

export function resolve(docs, ref) {
  if (!ref) return null
  const doc = docs.find(d => d.id === ref.doc && d.version === ref.version && d.source_version === ref.source_version)
  const section = doc?.sections.find(s => s.sid === ref.sid)
  if (!section || !Number.isInteger(ref.start) || !Number.isInteger(ref.end) ||
      ref.start < 0 || ref.start >= ref.end || ref.end > section.text.length) return null
  return { doc, section, text: section.text.slice(ref.start, ref.end) }
}

const normalize = text => text.toLowerCase()
  .replace(/没打卡|未打卡|忘打卡|漏打卡/g, '打卡')
  .replace(/获批|批准|批了|审批成功/g, '审批通过')
  .replace(/请了.{0,3}假/g, '请假')
  .replace(/旷工|缺席|旷课/g, '缺勤')
  .replace(/找谁|谁来|谁负责/g, '谁')
  .replace(/补打卡|补卡/g, '补签')
  .replace(/最晚|多久|截止|期限|几天/g, '时限')
  .replace(/毕业/g, '结业')
  .replace(/扫一扫|扫描二维码/g, '扫码')
  .replace(/哪里|在哪儿|怎么进/g, '入口')
  .replace(/退款/g, '退费')
  .replace(/不同之处|有没有|是否|请问|告诉我|帮我|怎么|如何|有关|查询|查一下|文档|资料|规则|这条|这个|这段|适用吗|什么|哪个|一样|区别|不同|对比|比较|原文|需要|可以|还有|甲院|标准版/g, ' ')

function tokens(value) {
  const list = []
  for (const word of normalize(value).match(/[a-z0-9_-]+|[\u4e00-\u9fff]+/g) || []) {
    if (/^[a-z0-9_-]/.test(word)) list.push(word)
    else for (let i = 1; i < word.length; i++) list.push(word.slice(i - 1, i + 1))
  }
  return new Set(list)
}

// 演示语料的业务词只用于辨别主题，不用于生成答案。临时文档不套用这个词表。
function topics(value) {
  const terms = normalize(value).match(/补签|签到|二维码|请假|销假|返岗|交接|退费|轮转|结业/g)
  return new Set(terms || [])
}

function pieces(section) {
  // 保留真实字符位置，长段落里的后半句也可定位。
  const hits = []
  for (const m of section.text.matchAll(/[^。！？\n]+[。！？]?/g)) {
    if (!m[0].trim()) continue
    const start = m.index + m[0].length - m[0].trimStart().length
    const text = m[0].trim()
    for (let i = 0; i < text.length; i += 180) {
      const chunk = text.slice(i, i + 200)
      hits.push({ text: chunk, start: start + i, end: start + i + chunk.length })
      if (i + 200 >= text.length) break
    }
  }
  return hits
}

export function locate(question, docs, context = {}) {
  const q = question.trim()
  const quote = resolve(docs, context.quote)
  const prior = resolve(docs, context.prior)
  const compare = /区别|不同|对比|比较|差异|一样|也适用|两者|异同/.test(q)
  const refer = /这段|这条|这句|上文|那边|刚才|那.{0,3}呢|也适用|甲院呢|标准版呢|这个/.test(q)
  const ref = quote || ((compare || refer || tokens(q).size < 2) && prior)
  const scope = /甲院/.test(q) && !/标准版/.test(q) ? '甲院' : /标准版/.test(q) && !/甲院/.test(q) ? '标准版' : ''
  const subject = tokens(q)
  const byContext = ref && (refer || compare || subject.size <= 2)
    ? tokens(ref.section.title + ' ' + (ref.section.text.length <= 200 ? ref.section.text : ref.text)) : new Set()
  const headingTerms = ref ? [...tokens(ref.section.title)] : []
  const directTopics = topics(q)
  const selectedTopics = directTopics.size || !ref ? directTopics : topics(ref.section.title + ' ' + ref.doc.title)
  const all = new Set([...subject, ...byContext])
  if (!all.size) return []
  const terms = [...all].map(t => {
    const present = docs.filter(doc => doc.sections.some(sec => sec.title.includes(t) || sec.text.toLowerCase().includes(t))).length
    const rarity = 1 + Math.log((docs.length + 1) / (1 + present))
    return { t, w: rarity * (subject.has(t) ? 1 : subject.size ? 0.28 : 0.8) }
  })
  const weighted = (s, factor) => terms.reduce((a, x) => a + (s.includes(x.t) ? x.w * factor : 0), 0)
  const candidates = []
  for (const doc of docs) {
    if (scope && !compare && doc.scope !== scope && !doc.local) continue
    const title = normalize(doc.title)
    for (const section of doc.sections) {
      const heading = normalize(section.title)
      if (!doc.local && selectedTopics.size) {
        const content = title + ' ' + heading + ' ' + normalize(section.text)
        if (![...selectedTopics].some(t => content.includes(t))) continue
      }
      const base = weighted(title, .32) + weighted(heading, 1.15)
      const spans = pieces(section)
      let best = null
      for (const span of spans) {
        const body = normalize(span.text)
        const combined = [heading, body, title].join(' ')
        const exact = [...subject].filter(t => combined.includes(t)).length
        const contextHits = [...byContext].filter(t => combined.includes(t)).length
        if (!exact && !contextHits) continue
        const match = weighted(body, 1)
        if (match === 0 && !weighted(heading, 1) && !weighted(title, 1)) continue
        let score = base + match
        if (contextHits && ref && (compare || refer)) score += Math.min(contextHits, 4) * .8
        if (scope === doc.scope) score += 1.5
        if (/谁|负责人/.test(q) && /老师|负责人|秘书|管理部门|财务人员|教师/.test(body)) score += 5
        if (/时限|多久|几天|最晚|期限/.test(q) && /工作日|天内|小时|截止/.test(body)) score += 4
        if (/入口|哪里|怎么|如何/.test(q) && /打开|点击|选择|进入/.test(body)) score += 1
        const sharesSubject = headingTerms.some(t => combined.includes(t))
        if (!best || score > best.score) best = { ...span, score, exact, contextHits, sharesSubject }
      }
      if (!best) continue
      // 短段保留完整上下文，避免把适用条件或同节例外移出证据。
      const { start, end } = section.text.length <= 132
        ? { start: 0, end: section.text.length } : best
      candidates.push({ ...best, scope: doc.scope, ref: anchor(doc, section, start, end) })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  const strong = candidates.filter(c => c.score >= candidates[0].score * .32)
  const first = strong[0]
  if (!first || (!byContext.size && subject.size > 3 && first.exact < 2)) return []
  if (scope && !candidates.some(c => (c.scope === scope || c.scope === '本机会话') && (!compare || !ref || c.sharesSubject))) return []
  const results = [first]
  if (!scope || compare) {
    const other = candidates.find(c => c.scope !== first.scope && c.ref.doc !== first.ref.doc &&
      (!ref || !compare || c.sharesSubject || c.exact > 1) &&
      ((c.score >= first.score * (compare ? .32 : .54) && (c.exact || c.contextHits)) ||
       (compare && ref && c.contextHits >= 3)))
    if (other) results.push(other)
  }
  for (const c of strong) {
    if (results.includes(c) || c.score < first.score * .54) continue
    if (ref && compare && !c.sharesSubject && c.exact < 2) continue
    if (results.some(r => c.ref.doc === r.ref.doc) && !/以及|、|，|流程|哪些|时限|最晚/.test(q)) continue
    if (results.length >= 3) break
    results.push(c)
  }
  return results.map(r => r.ref)
}
