// Render a small, non-HTML subset of model output. Text stays escaped by Vue.
export function answerBlocks(text) {
  const lines=text.replace(/\r\n?/g,'\n').split('\n')
  const blocks=[]
  const cells=line=>line.trim().replace(/^\||\|$/g,'').split('|').map(s=>s.trim())
  const tableRow=line=>line?.trim().startsWith('|') && cells(line).length>1
  for (let i=0;i<lines.length;i++) {
    const line=lines[i].trimEnd()
    if (!line) continue
    if (tableRow(line) && tableRow(lines[i+1]) && cells(lines[i+1]).every(c=>/^:?-{3,}:?$/.test(c))) {
      const header=cells(line)
      const rows=[]
      i++
      while (tableRow(lines[i+1]) && cells(lines[i+1]).length===header.length) rows.push(cells(lines[++i]))
      blocks.push({tag:'table',header,rows})
      continue
    }
    if (/^>\s?/.test(line)) {
      const quotes=[line.replace(/^>\s?/,'')]
      while (lines[i+1]?.startsWith('>')) quotes.push(lines[++i].replace(/^>\s?/,''))
      blocks.push({tag:'blockquote',text:quotes.join('\n')})
    } else if (/^#{1,5}\s/.test(line)) blocks.push({tag:'h3',text:line.replace(/^#+\s+/,'')})
    else if (/^---+$/.test(line)) blocks.push({tag:'hr',text:''})
    else blocks.push({tag:'p',text:line})
  }
  return blocks
}
