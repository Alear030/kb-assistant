// 上传弹窗的两套来源：演示走本地虚构规则，连上真实库时走服务端查重。返回同一种结构。
import { CLASSES, ME, RELATION, TYPES, addDocument, blocks, cardProblems, check, diff, draftCard, nextVersion, parseUpload, undoDocument, updateDocument } from './intake.js'

export const REAL_CLASSES = ['产品项目', '外部参考', '团队方法', '通用知识']
export const REAL_TYPES = ['功能说明', '配置说明', '版本更新说明', '标准', '设计文档', '项目说明', '需求文档', '测试文档', '接口文档', '部署和使用手册', '技能', '其他']

// 文件会发给外部模型，疑似个人信息或密钥先提示
export function sensitive(text) {
  const found = []
  if (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(text)) found.push('手机号')
  if (/(?<!\d)\d{17}[\dXx](?!\d)/.test(text)) found.push('身份证号')
  if (/(?:密码|口令|password|passwd|secret|token|api[_-]?key)["'`* ]*[:：=]\s*["'`]?[A-Za-z0-9@#$%^&*._-]{6,}|sk-[A-Za-z0-9_-]{16,}/i.test(text)) found.push('密码或密钥')
  return found
}

export const edition = d => d?.version ? 'v' + d.version : d?.updated ? d.updated + ' 版' : ''

export function demoUploads(state) {
  const row = d => ({ ...d, can_update: d.owner === ME })
  return {
    real: false, classes: CLASSES, types: TYPES, account: ME,
    async open(name, text) {
      const f = parseUpload(name, text)
      return { ...f, count: f.sections.length }
    },
    async draft(file) { return draftCard(file) },
    async submit(file, card, target, attempt) {
      await new Promise(done => setTimeout(done, 1500))
      let v = check(file, state.docs, state.old, attempt)
      // 已指定更新哪一篇时，只核对有没有一致的内容，其余直接进入更新确认
      if (target && !['same', 'outdated'].includes(v.relation)) v = { relation: 'version', target: target.id, p: 1, chosen: true }
      const doc = state.docs.find(d => d.id === v.target)
      const items = doc && v.relation === 'version' ? diff(doc, file) : []
      return { relation: v.relation, version: v.version, chosen: v.chosen, next: doc && nextVersion(state, doc, file.version),
        similar: doc && v.relation !== 'failed' ? [{ ...row(doc), label: RELATION[v.relation], confidence: v.p, changes: { total: items.length, items } }] : [],
        document: blocks(v) ? null : addDocument(state, file, card) }
    },
    async update(result, doc, file, card) { return updateDocument(state, doc.id, file, card) },
    async undo(doc) { return { document: undoDocument(state, doc.id, doc.version), withdrawn: doc } },
    async save(result, note, file, card) { return addDocument(state, file, card, note) }
  }
}

export function serverUploads(request, account) {
  const call = (action, body) => request('kb/intake/' + action, body)
  return {
    real: true, classes: REAL_CLASSES, types: REAL_TYPES, account,
    async open(name, text) {
      const f = await call('files', { name, text })
      return { ...f, count: f.sections, text }
    },
    async draft(file) {
      const c = await request('kb/draft', { file: file.file })
      return { class: REAL_CLASSES.includes(c.class) ? c.class : undefined, types: (c.type || []).slice(0, 2), system: c.system || [], customer: c.customer || [], summary: c.summary || '', points: c.points || [] }
    },
    async submit(file, card, target) {
      return call('upload', { file: file.file, card: wire(card), target: target?.id })
    },
    async update(result, doc) { return (await call('update', { check: result.check, doc: doc.id, source_version: doc.source_version })).document },
    async undo(doc, session) { return call('undo', { doc: doc.id, source_version: doc.source_version, session }) },
    async save(result, note) { return (await call('save', { check: result.check, difference: note })).document }
  }
}
const wire = c => ({ class: c.class, type: c.types, system: c.system, customer: c.customer, summary: c.summary.trim(), points: c.points.filter(p => p.trim()) })
export { cardProblems }
