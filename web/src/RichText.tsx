/** Shows the simple formatting models use: bold text and lists. Everything else stays plain text. */
export function RichText({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const bullet = /^\s*(?:[-*•]|\d+\.)\s+/.exec(line);
    const last = blocks.at(-1);
    const content = bullet ? line.slice(bullet[0].length) : line;
    if (bullet && last?.list) last.lines.push(content);
    else blocks.push({ list: Boolean(bullet), lines: [content] });
  }
  return blocks.map((block, i) =>
    block.list ? (
      <ul key={i}>{block.lines.map((line, j) => <li key={j}>{bold(line)}</li>)}</ul>
    ) : (
      <p key={i}>{bold(block.lines[0]!)}</p>
    ),
  );
}

const bold = (line: string) =>
  line.split(/\*\*(.+?)\*\*/g).map((piece, i) => (i % 2 ? <strong key={i}>{piece}</strong> : piece));
