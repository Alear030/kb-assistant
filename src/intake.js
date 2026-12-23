// 上传、查重、更新的演示规则。
// 资料全部虚构；查重关系为预置结果，自选文件按文字重合给出演示判断。
import { documents } from './documents.js'

export const ME = '030'
export const TODAY = '2026-12-22'
export const CLASSES = ['产品项目', '团队方法', '通用知识']
export const TYPES = ['管理制度', '操作指南', '接口说明', '需求说明', '常见问题']

// 上传人由登录身份记录，不能手填
const people = {
  attendance: [ME, '产品部', '2026-11-03'], handoff: ['周岚', '测试部', '2026-10-21'],
  makeup: [ME, '产品部', '2026-09-16'], signin: [ME, '产品部', '2026-11-18'],
  onsite: ['何川', '开发部', '2026-10-09'], review: ['周岚', '测试部', '2026-08-27'],
  rotation: ['何川', '开发部', '2026-09-30'], invoice: ['林知夏', '产品部', '2026-07-14']
}
export function library() {
  return documents.map(d => {
    const [owner, department, updated] = people[d.id]
    return { ...d, owner, department, updated, status: '现行' }
  })
}

const base = id => documents.find(d => d.id === id)
const md = (title, meta, rows) => `# ${title}\n\n> ${meta}\n\n` + rows.map(([t, x]) => `## ${t}\n\n${x}\n`).join('\n')
const rows = (id, change = {}) => base(id).sections.map(s => [s.title, change[s.title] ?? s.text])

export const samples = [
  {
    key: 'same', name: '进修学员考勤管理规范（排版整理）.md', hint: '只调整了排版',
    text: '# 进修学员考勤管理规范\n\n> 版本：2.1　适用：标准版\n\n' + base('attendance').sections.map(s => `### **${s.title}**\n\n* ${s.text}\n`).join('\n\n')
  },
  {
    key: 'version', name: '进修学员考勤管理规范_2.2.md', hint: '本人上传过的规范，修订了两节',
    text: md('进修学员考勤管理规范', '版本：2.2　适用：标准版', [
      ...rows('attendance', {
        '请假期间的打卡': '请假审批通过后，假期覆盖的排班时段免于打卡，不计为缺勤。未被假期覆盖的时段仍需正常打卡。半天假只免除对应的上午或下午时段。',
        '提前返岗': '学员提前返岗时，由学员在手机端提交销假，带教老师确认实际返岗时间。从返岗后的第一个排班时段起，恢复正常打卡。'
      }),
      ['考勤记录保存', '考勤明细和复核材料保存至学员结业后一年，期间可由教学秘书导出。']
    ]),
    verdict: { target: 'attendance', relation: 'version', p: 0.99 },
    card: {
      class: '产品项目', types: ['管理制度'],
      summary: '说明进修学员考勤的计算方式和处理责任。考勤按排班时段分别计算，请假获批后覆盖的时段免于打卡，半天假只免除对应的上午或下午。学员提前返岗须在手机端提交销假，由带教老师确认后恢复打卡。教学秘书负责核对排班、请假和打卡记录，次月第一个工作日导出明细提交科室确认。学员对结果有异议时可附材料申请复核，考勤记录保存至结业后一年。',
      points: ['请假获批后，假期覆盖的时段不计缺勤', '半天假只免除对应时段的打卡', '提前返岗由学员提交销假，带教老师确认', '月度考勤由教学秘书汇总，科室负责人确认']
    }
  },
  {
    key: 'other', name: '甲院进修考勤补充规定_1.4.md', hint: '库里的那篇由测试部周岚上传',
    text: md('甲院进修考勤补充规定', '版本：1.4　适用：甲院', rows('handoff', {
      '如何确认交接': '科室教学秘书进入进修管理，打开交接记录，核对交接人和交接时间后，选择确认交接。交接人未填写时不能确认。',
      '交接遗漏': '未完成确认的交接记录，每周五由科室教学秘书逐条复核。补录完成后，考勤状态自动更新。'
    })),
    verdict: { target: 'handoff', relation: 'version', p: 0.98 },
    card: {
      class: '产品项目', types: ['管理制度'],
      summary: '说明甲院在标准版考勤规范之外的补充要求，适用于甲院各临床科室的进修学员。请假获批后还须由所在科室确认交接，请假时段才记为免打卡，确认前显示待核对且暂不计缺勤。交接由科室教学秘书在进修管理中核对交接人和时间后确认，交接人未填写时不能确认。遗漏的交接每周五逐条复核，学员提前返岗须联系教学秘书提交销假申请。',
      points: ['甲院请假获批后，还要科室确认交接', '交接人未填写时不能确认交接', '遗漏的交接每周五复核', '提前返岗须向科室教学秘书申请销假']
    }
  },
  {
    key: 'judge', name: '教学活动签到说明（授课教师）.md', hint: '和学员版说明很像，读者不同',
    text: md('教学活动签到说明（授课教师）', '版本：1.0　适用：标准版', [
      ['参加条件', '已排课的授课教师可在教学活动中查看本人授课的场次。'],
      ['签到入口', '进入“我的授课”，选择对应场次，打开活动详情页，点击“开启签到”。开启后学员端才显示签到按钮。'],
      ['签到结果', '活动结束后，授课教师可在活动名单中查看每位学员的签到时间，并导出签到结果。'],
      ['代为补录', '学员到场但未能签到时，授课教师可在活动结束当日为其补录，并填写原因。']
    ]),
    verdict: { target: 'signin', relation: 'version', p: 0.61 },
    agent: { action: 'save', reason: '两篇读者不同：库里那篇教学员怎么签到，这篇教授课教师怎么开启签到和补录。取代后学员就查不到自己的入口了，所以另存。', note: '供授课教师使用，讲开启签到和补录；学员签到见原说明' },
    card: {
      class: '产品项目', types: ['操作指南'],
      summary: '供授课教师使用，说明教学活动签到的开启、查看和补录方法。已排课的教师在我的授课中选择场次，进入活动详情页开启签到，开启后学员端才会出现签到按钮。活动结束后，教师可以在活动名单中查看每位学员的签到时间并导出结果。学员到场但未能完成签到的，教师可在活动结束当日代为补录并填写原因，学员自己如何签到请查阅学员版的签到说明。',
      points: ['教师先开启签到，学员端才显示按钮', '活动名单可查看并导出签到结果', '未签到的学员可在当日由教师补录']
    }
  },
  {
    key: 'distinct', name: '乙院教学活动现场签到.md', hint: '和甲院的说明用了同一套模板',
    text: md('乙院教学活动现场签到', '版本：1.0　适用：乙院', [
      ['适用场次', '乙院线下教学活动采用工作证刷卡签到。线上活动仍沿用标准流程。'],
      ['签到入口', '到场后在会议室门口的签到机上刷工作证。看到签到成功提示后可在活动详情中查看记录。'],
      ['忘带工作证', '忘带工作证时，请向活动主持人报工号，由主持人在签到机上登记。'],
      ['名单核对', '现场未能完成签到的学员，请联系活动主持人核对本场报名名单。']
    ]),
    verdict: { target: 'onsite', relation: 'distinct', p: 0.96 },
    card: {
      class: '产品项目', types: ['操作指南'],
      summary: '说明乙院线下教学活动的现场签到方法，线上活动仍沿用标准流程。学员到场后在会议室门口的签到机上刷工作证，看到签到成功的提示后，可以在活动详情中查看本人的签到记录。忘带工作证时向活动主持人报工号，由主持人在签到机上登记。现场仍未能完成签到的学员，联系主持人核对本场的报名名单。甲院采用现场扫码签到，两家医院的做法不能混用。',
      points: ['乙院线下活动刷工作证签到', '忘带工作证时由主持人按工号登记', '线上活动沿用标准流程']
    }
  },
  {
    key: 'contained', name: '补签申请时限说明.md', hint: '内容已包含在补签办理指南里',
    text: md('补签申请时限说明', '版本：1.0　适用：标准版', [
      ['申请时限', '补签申请须在漏打卡后的三个工作日内提交，逾期联系科室教学秘书。'],
      ['退回与重提', '补签申请被退回时，请先查看退回原因，补充到岗凭证后重新提交。']
    ]),
    verdict: { target: 'makeup', relation: 'contained', p: 0.93 },
    card: {
      class: '产品项目', types: ['常见问题'],
      summary: '单独说明进修学员补签申请的提交时限和退回后的处理方法。学员实际到岗但忘记打卡时，须在漏打卡后的三个工作日内提交补签申请，超过时限的不能自行提交，需要联系科室教学秘书处理。申请被退回时，先查看审批人填写的退回原因，按要求补充到岗凭证后重新提交。补签的适用条件、审批人和进度查询方法，请查阅进修学员补签办理指南的完整说明。',
      points: ['漏打卡后三个工作日内提交补签', '逾期联系科室教学秘书处理', '退回后补充到岗凭证再提交']
    }
  },
  {
    key: 'images', name: '进修学员报到流程.md', hint: '含两张本机图片',
    text: md('进修学员报到流程', '版本：1.0　适用：标准版', [
      ['报到前准备', '学员收到录取通知后，在系统中核对个人信息，准备身份证明和执业证书原件。\n\n![准备材料清单](C:\\Users\\Public\\图片\\材料清单.png)'],
      ['现场报到', '到教学管理部门核验原件，领取工作证和门禁卡。核验通过后，系统中的状态变为已报到。\n\n![报到窗口位置](./images/报到窗口.png)'],
      ['科室入科', '报到当日到第一个轮转科室，由科室教学秘书确认入科，次日起开始排班和考勤。']
    ]),
    verdict: { relation: 'unrelated', p: 0.99 },
    card: {
      class: '产品项目', types: ['操作指南'],
      summary: '说明进修学员从收到录取通知到进入科室的报到步骤。学员先在系统中核对个人信息，准备身份证明和执业证书原件，再到教学管理部门现场核验，领取工作证和门禁卡，核验通过后系统状态变为已报到。报到当日须前往第一个轮转科室，由科室教学秘书确认入科，次日起开始排班和考勤。尚未完成入科确认的学员，不会出现在科室的排班名单中。',
      points: ['报到须携带身份证明和执业证书原件', '核验通过后状态变为已报到', '科室确认入科后，次日开始排班考勤']
    }
  },
  {
    key: 'retry', name: '进修请假常见问题.md', hint: '首次查重没有返回结果',
    text: md('进修请假常见问题', '版本：1.0　适用：标准版', [
      ['请假能不能撤回', '审批人处理之前，学员可以在请假记录中撤回申请。审批通过后需要走销假。'],
      ['病假要不要证明', '病假超过一天须上传医院开具的证明，可在返岗后两个工作日内补交。'],
      ['假期内想参加培训', '请假期间仍可报名教学活动，签到记录正常保留，不影响请假状态。']
    ]),
    verdict: { target: 'attendance', relation: 'distinct', p: 0.94, failOnce: true },
    card: {
      class: '产品项目', types: ['常见问题'],
      summary: '汇总进修学员请假时常问的三个问题。申请在审批人处理之前可以自行撤回，审批通过后需要提交销假。病假超过一天须上传医院开具的证明，来不及上传的，可以在返岗后两个工作日内补交。请假期间学员仍可报名并参加教学活动，签到记录正常保留，不会改变请假状态。请假时段是否需要打卡、提前返岗如何处理，请查阅进修学员考勤管理规范的对应章节。',
      points: ['审批前可以撤回请假申请', '病假超过一天须上传证明', '请假期间可以参加教学活动']
    }
  },
  {
    key: 'rewrite', name: '补签办理指南_2.0.md', hint: '整篇重写，适合直接指定更新哪篇', target: 'makeup',
    text: md('进修学员补签办理指南', '版本：2.0　适用：标准版', [
      ['谁可以申请', '当天在岗、系统里却没有打卡记录的进修学员。假期内或已核准免打卡的时段不能申请。'],
      ['三步完成补签', '打开手机端“我的考勤”，点开缺卡的日期；选择漏打卡原因并上传到岗凭证；提交给当日带教老师。'],
      ['什么时候截止', '从缺卡次日算起，五个工作日内都能提交。过期后页面不再显示补签按钮。'],
      ['没通过怎么办', '带教老师会写明原因。按提示换一张凭证，仍在期限内就可以再交一次。']
    ]),
    verdict: { relation: 'unrelated', p: 0.72 },
    card: {
      class: '产品项目', types: ['操作指南'],
      summary: '指导进修学员在手机端完成补签。当天在岗但没有打卡记录的学员可以申请，假期内或已核准免打卡的时段不能申请。学员在我的考勤中点开缺卡日期，选择原因并上传到岗凭证，提交给当日的带教老师审批。从缺卡次日算起五个工作日内都可以提交，过期后页面不再显示补签按钮。申请没有通过时查看老师写明的原因，在期限内更换凭证后可以再次提交。',
      points: ['在岗但没有打卡记录才能申请补签', '补签在手机端提交给当日带教老师', '缺卡次日起五个工作日内有效', '未通过时可在期限内换凭证重交']
    }
  }
]

export const RELATION = {
  same: '内容一致', outdated: '与旧版一致', version: '同一份资料的不同版本',
  contained: '内容已包含在另一篇里', distinct: '相似，但各自独立', unrelated: '没有相似资料'
}

const fold = t => t.replace(/[\s#*|\-_>`]+/g, '')
const bodyOf = d => fold(d.sections.map(s => s.title + s.text).join(''))

/** 只识别 Markdown 标题；首个一级标题作资料名，引用行里的版本和适用范围写入资料信息。 */
export function parseUpload(name, text) {
  const content = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()
  if (!/\.(md|markdown)$/i.test(name)) throw new Error('目前支持 Markdown 文件，请选择 .md 文件。')
  if (!content || content.includes('\0') || content.includes('\uFFFD')) throw new Error('没有读到有效文字，请选择 UTF-8 编码的 Markdown。')
  let title = '', version = '', scope = '', current = null
  const sections = []
  for (const line of content.split('\n')) {
    const h = line.match(/^(#{1,6})\s+(.+)/)
    if (h && h[1].length === 1 && !title) { title = h[2].replace(/\*+/g, '').trim(); continue }
    if (h) { current = { title: h[2].replace(/\*+/g, '').trim(), lines: [] }; sections.push(current); continue }
    if (!current && /^>/.test(line)) {
      version ||= line.match(/版本[：:]\s*v?([\d.]+)/)?.[1] || ''
      scope ||= line.match(/适用[：:]\s*([^\s　]+)/)?.[1] || ''
      continue
    }
    if (!current && line.trim()) { current = { title: '正文', lines: [] }; sections.push(current) }
    current?.lines.push(line)
  }
  const images = [...content.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].filter(m => !/^https?:/i.test(m[2])).map(m => ({ alt: m[1] || '未命名图片', path: m[2] }))
  const clean = sections.map(s => ({ title: s.title, text: s.lines.join('\n').replace(/^[*-]\s+/gm, '').replace(/!\[([^\]]*)\]\((?!https?:)[^)]+\)/g, '（图片：$1）').trim() })).filter(s => s.text)
  if (!clean.length) throw new Error('文件只有标题，没有正文，不能入库。')
  return { name, text, title: title || name.replace(/\.[^.]+$/, ''), version: version || '1.0', scope: scope || '标准版',
    sections: clean, images, plain: !sections.some(s => s.title !== '正文'), chars: clean.reduce((n, s) => n + s.text.length, 0) }
}

function grams(text) {
  const out = new Set()
  for (let i = 0; i + 4 <= text.length; i++) out.add(text.slice(i, i + 4))
  return out
}

/** 查重：先比去掉排版的内容，再看预置关系；自选文件用文字重合演示。 */
export function check(file, docs, old = [], attempt = 1) {
  const mine = bodyOf(file)
  const same = docs.find(d => bodyOf(d) === mine)
  if (same) return { relation: 'same', target: same.id, p: 1 }
  const past = old.find(d => d.status !== '已撤回' && bodyOf(d) === mine)
  if (past) return { relation: 'outdated', target: past.id, version: past.version, p: 1 }
  const preset = samples.find(s => s.name === file.name && s.text === file.text)?.verdict
  if (preset?.failOnce && attempt === 1) return { relation: 'failed', target: preset.target }
  if (preset && (!preset.target || docs.some(d => d.id === preset.target))) return { ...preset }
  const g = grams(mine)
  let best = { p: 0 }
  for (const d of docs) {
    const o = grams(bodyOf(d)), n = [...g].filter(x => o.has(x)).length
    const p = n / (g.size + o.size - n || 1), inside = n / (g.size || 1)
    if (p > best.p) best = { target: d.id, p, inside }
  }
  if (best.p >= .5) return { relation: 'version', target: best.target, p: .9 }
  if (best.inside >= .85) return { relation: 'contained', target: best.target, p: .9 }
  return best.p >= .15 ? { relation: 'distinct', target: best.target, p: .9 } : { relation: 'unrelated', p: .9 }
}

/** 会停下来等决定的关系；其余直接入库。 */
export const blocks = v => ['same', 'outdated', 'version', 'failed'].includes(v.relation)

export function diff(before, after) {
  const out = []
  const left = new Map(before.sections.map(s => [s.title, s.text]))
  for (const s of after.sections) {
    if (!left.has(s.title)) out.push({ type: '新增', title: s.title, after: s.text })
    else if (fold(left.get(s.title)) !== fold(s.text)) out.push({ type: '修改', title: s.title, before: left.get(s.title), after: s.text })
    left.delete(s.title)
  }
  for (const [title, text] of left) out.push({ type: '删除', title, before: text })
  return out
}

/** 资料卡三项。样例预置，自选文件由正文起草，提交前须补足字数。 */
export function draftCard(file) {
  const preset = samples.find(s => s.name === file.name && s.text === file.text)?.card
  if (preset) return { ...preset, types: [...preset.types], points: [...preset.points] }
  const first = file.sections.map(s => s.text.split(/(?<=[。！？])/)[0].replace(/\s+/g, ' ').trim())
  return { class: '产品项目', types: ['操作指南'], summary: (file.title + '。' + first.join('')).slice(0, 200), points: first.slice(0, 4).map(x => x.slice(0, 40)) }
}
export function cardProblems(card) {
  const n = card.summary.trim().length, points = card.points.filter(p => p.trim()).length
  return [
    !card.types.length && '至少选一个类型', card.types.length > 2 && '类型最多选两个',
    (n < 150 || n > 200) && `概述需要 150–200 字，现在 ${n} 字`, (points < 3 || points > 5) && `分论点需要 3–5 条，现在 ${points} 条`
  ].filter(Boolean)
}

function build(id, file, card, extra) {
  return { id, title: file.title, scope: file.scope, version: file.version, owner: ME, department: '产品部', updated: TODAY, status: '现行', card, ...extra,
    sections: file.sections.map((s, i) => ({ sid: id + '-' + (i + 1), number: i + 1, title: s.title, text: s.text })) }
}

/** 另存或直接入库：成为一份独立资料。 */
export function addDocument(state, file, card, note = '') {
  const doc = build('up' + (++state.uploads), file, card, { note })
  state.docs.unshift(doc)
  return doc
}

export function nextVersion(state, last, version) {
  const used = [last, ...state.old.filter(d => d.id === last.id)].map(d => d.version)
  while (used.includes(version)) version = version.replace(/\d+$/, n => +n + 1)
  return version
}

/** 更新：旧版保留供引用回查，不再参与检索。只能更新本人上传的资料。 */
export function updateDocument(state, id, file, card) {
  const i = state.docs.findIndex(d => d.id === id), last = state.docs[i]
  if (!last) throw new Error('找不到要更新的资料。')
  if (last.owner !== ME) throw new Error('这份资料由' + last.owner + '上传，你不能更新。')
  const version = nextVersion(state, last, file.version)
  const doc = build(id, { ...file, version, title: file.title || last.title }, card, { note: last.note, replaces: last.version })
  state.old.unshift({ ...last, status: '已被取代' })
  state.docs.splice(i, 1)
  state.docs.unshift(doc)
  return doc
}

/** 撤回更新：恢复被取代的那一版，撤回的版本只供引用回查。 */
export function undoDocument(state, id, version) {
  const i = state.docs.findIndex(d => d.id === id), now = state.docs[i]
  if (now?.version !== version) throw new Error('这份资料之后又更新过，不能撤回这一次。请打开现行版核对。')
  if (now.owner !== ME) throw new Error('这份资料由' + now.owner + '上传，你不能撤回。')
  const k = state.old.findIndex(d => d.id === id && d.version === now.replaces)
  if (k < 0) throw new Error('这份资料没有可恢复的旧版。')
  const [last] = state.old.splice(k, 1), doc = { ...last, status: '现行' }
  state.old.unshift({ ...now, status: '已撤回' })
  state.docs.splice(i, 1, doc)
  return doc
}
