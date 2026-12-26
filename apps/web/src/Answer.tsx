import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export default function Answer({ text }: { text: string }) {
  return (
    <div className="answer">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={["img"]}
        components={{
          a: ({ href, children }) => href && /^https?:\/\//i.test(href)
            ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
            : <>{children}</>,
          table: ({ children }) => <div className="table-scroll"><table>{children}</table></div>,
        }}
      >{text}</Markdown>
    </div>
  );
}
