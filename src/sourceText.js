// Keep every character in the DOM, including hidden Markdown delimiters. Selection
// and MCP links must still address the immutable original, in UTF-16 offsets here.
const token = /^(?:`{3,}|~{3,})[^\n]*|^#{1,6}[ \t]+|^>[ \t]?|^[-+*][ \t]+|^-{3,}[ \t]*$|^-[ \t]*$|`[^`\n]+`|\*\*[^*`\n]+\*\*/gm

export function sourceRuns(raw) {
  const runs=[]
  let pos=0, fence=''
  function emit(end,kind='') {
    if (end>pos) runs.push({start:pos,end,kind,text:raw.slice(pos,end)})
    pos=end
  }
  for (const match of raw.matchAll(token)) {
    const x=match[0], i=match.index
    if (x.startsWith('```')||x.startsWith('~~~')) {
      if (!fence) fence=x.slice(0,3)
      else if (x.startsWith(fence)) fence=''
      continue
    }
    if (fence || i<pos || raw[i-1]==='\\') continue
    emit(i)
    if (x.startsWith('**') || x.startsWith('`')) {
      const n=x[0]==='*'?2:1
      emit(i+n,'syntax')
      emit(i+x.length-n,n===2?'strong':'code')
      emit(i+x.length,'syntax')
    } else if (x.startsWith('#') || x.startsWith('>')) {
      emit(i+x.length,'syntax')
    } else {
      emit(i+x.length,/^[-+*]\s+$/.test(x)?'bullet':'divider')
    }
  }
  emit(raw.length)
  return runs
}

const visible=run=>!['syntax','bullet','divider'].includes(run.kind)
export function readableText(raw,start=0,end=raw.length) {
  // Parse the entire section first: a selection can stop inside a bold span.
  return sourceRuns(raw).filter(r=>visible(r) && r.end>start && r.start<end)
    .map(r=>raw.slice(Math.max(r.start,start),Math.min(r.end,end))).join('')
}

// A phrase copied from the reader may cross invisible delimiters. Map its
// two boundaries separately so the citation still uses original coordinates.
export function visibleMatches(raw,phrase) {
  const runs=sourceRuns(raw).filter(visible)
  let line=''
  for (const run of runs) {
    run.offset=line.length
    line+=run.text
  }
  const result=[]
  if (!phrase || line===raw) return result
  for (let i=line.indexOf(phrase);i>=0 && result.length<10;i=line.indexOf(phrase,i+1)) {
    const last=i+phrase.length-1
    const left=runs.find(r=>r.offset+r.text.length>i)
    const right=runs.find(r=>r.offset+r.text.length>last)
    result.push([left.start+i-left.offset,right.start+last-right.offset+1])
  }
  return result
}

export function citationLabel(doc,section) {
  const version=String(doc.version??'').trim()
  return [version && (/^v/i.test(version)?version:'v'+version),'§'+section.number].filter(Boolean).join(' · ')
}
