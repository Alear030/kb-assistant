import { visibleMatches } from './sourceText.js'

// Protocol offsets count Unicode code points. DOM Range uses UTF-16 code units.
export function parseSource(value, origin = window.location.origin) {
  const u = new URL(value,origin)
  const localOrigin=/^http:\/\/(127\.0\.0\.1|localhost):(5187|5198)$/
  if ((u.origin !== origin && !(localOrigin.test(origin) && u.origin==='http://127.0.0.1:5187')) ||
      u.username || u.password || u.pathname !== '/' || !u.hash.startsWith('#source?')) throw Error('这条出处不属于当前知识库。')
  const fields = new URLSearchParams(u.hash.slice(8))
  const ref = Object.fromEntries(fields)
  if (!ref.doc || !ref.source_version || Array.from(fields).length !== Object.keys(ref).length ||
      Object.keys(ref).some(k => !['doc','source_version','sid','start','end'].includes(k))) throw Error('原文链接缺少有效版本。')
  if ('start' in ref || 'end' in ref) {
    if (!ref.sid || !/^\d+$/.test(ref.start) || !/^\d+$/.test(ref.end)) throw Error('原文位置无效。')
    ref.start = Number(ref.start)
    ref.end = Number(ref.end)
  }
  return ref
}

export function locatePhrase(doc,sid,text) {
  if (typeof text!=='string' || !text.trim()) throw Error('请提供原文中的连续文字。')
  const positions=[]
  for (const part of doc.sections) {
    if (sid && part.sid!==sid) continue
    const matches=new Map(visibleMatches(part.text,text))
    for (let i=part.text.indexOf(text); i>=0 && matches.size<10; i=part.text.indexOf(text,i+1))
      matches.set(i,i+text.length)
    for (const [i,end] of matches)
      positions.push({sid:part.sid,start:Array.from(part.text.slice(0,i)).length,end:Array.from(part.text.slice(0,end)).length})
    if (positions.length>=10) break
  }
  if (!positions.length) throw Error('未找到对应原句，页面未变化。')
  if (positions.length>1) throw Error('有多个位置，请按章节和区间指明。'+JSON.stringify(positions))
  return {doc:doc.id,source_version:doc.source_version,...positions[0]}
}

export function toAnchor(doc, ref) {
  if (!doc || !ref.source_version || ref.source_version !== doc.source_version || ref.doc !== doc.id)
    throw Error('原件版本已变化，请重新查阅。')
  const section = ref.sid === undefined ? doc.sections[0] : doc.sections.find(s => s.sid === ref.sid)
  if (!section) throw Error('未找到对应章节。')
  const points = Array.from(section.text)
  const start = ref.start ?? 0, end = ref.end ?? points.length
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > points.length)
    throw Error('原文区间已失效，请核对出处。')
  return {doc:doc.id, version:doc.version, source_version:ref.source_version, sid:section.sid,
    start:points.slice(0,start).join('').length, end:points.slice(0,end).join('').length}
}

export function toReference(doc, a) {
  const section=doc.sections.find(s => s.sid === a.sid)
  if (!section || a.doc !== doc.id || doc.source_version !== a.source_version) throw Error('引用与原件版本不一致。')
  return { doc:doc.id, source_version:doc.source_version, sid:a.sid,
    start:Array.from(section.text.slice(0,a.start)).length, end:Array.from(section.text.slice(0,a.end)).length }
}

export function answerParts(text,origin=window.location.origin) {
  const out = []
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)）\]，。；<>"`]+)/g
  let start=0
  for (const m of text.matchAll(pattern)) {
    const link=m[2] || m[3]
    try { parseSource(link,origin) } catch { continue }
    out.push({text:text.slice(start,m.index)}, {text:m[1] || '查看原文',link})
    start=m.index+m[0].length
  }
  out.push({text:text.slice(start)})
  return out.flatMap(part=>{
    if (part.link) return part
    const pieces=[]
    let at=0
    for (const m of part.text.matchAll(/\*\*([^*\n]+)\*\*|`([^`\n]+)`|^#{1,4} (.+)$/gm)) {
      pieces.push({text:part.text.slice(at,m.index)},{tag:m[2]?'code':'strong',text:m[1]||m[2]||m[3]})
      at=m.index+m[0].length
    }
    pieces.push({text:part.text.slice(at)})
    return pieces
  })
}
