// Render a small, inert subset. Model text never creates HTML, URLs or network requests.
export function AssistantReply({ text }: { text: string }) {
  return (
    <div className="m5-reply">
      {text.split(/(```[^\n]*\n[\s\S]*?```)/g).map((part, i) =>
        i % 2 ? (
          <pre key={i}>
            <code>{part.slice(part.indexOf('\n') + 1, -3)}</code>
          </pre>
        ) : (
          part.split('\n').map((line, j) => {
            const heading = /^#{1,4}\s+/.test(line);
            const body = line
              .replace(/^#{1,4}\s+/, '')
              .replace(/^[-*]\s+/, '• ')
              .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
              .map((s, k) =>
                k % 2 === 0 ? (
                  s
                ) : s.startsWith('`') ? (
                  <code key={k}>{s.slice(1, -1)}</code>
                ) : (
                  <strong key={k}>{s.slice(2, -2)}</strong>
                ),
              );
            return <div key={i + '-' + j}>{heading ? <strong>{body}</strong> : line ? body : <br />}</div>;
          })
        ),
      )}
    </div>
  );
}
