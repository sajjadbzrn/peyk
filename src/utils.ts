import type { Message } from "./types.ts";

export function generateId(): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 10);
  return `${timestamp}-${random}`;
}

export function sanitizeHtml(text: string): string {
  const map: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#x27;",
  };
  return text.replace(/[&<>"']/g, (char) => map[char] ?? char);
}

// Simple markdown-like renderer for code blocks, bold, italic, inline code
export function renderMarkdown(text: string): string {
  const escaped = sanitizeHtml(text);

  // Extract fenced code blocks and replace with placeholders to protect them
  const codeBlocks: string[] = [];
  let html = escaped.replace(
    /```(\w*)\n([\s\S]*?)```/g,
    (_, lang, code) => {
      const langClass = lang ? ` class="language-${sanitizeHtml(lang)}"` : "";
      const block = `<pre${langClass}><code>${code.trim()}</code></pre>`;
      codeBlocks.push(block);
      return `%%CODEBLOCK_${codeBlocks.length - 1}%%`;
    },
  );

  // Inline code
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Bold
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  // Italic
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  // Links
  html = html.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );

  // Paragraphs (double newlines) — safe now since code blocks are placeholders
  const paragraphs = html.split(/\n\n+/);
  if (paragraphs.length > 1) {
    html = paragraphs
      .map((p) => {
        const trimmed = p.trim();
        if (!trimmed) return "";
        // Single line breaks within paragraphs
        const withBreaks = trimmed.replace(/\n/g, "<br>");
        return `<p>${withBreaks}</p>`;
      })
      .join("\n");
  } else {
    // Single paragraph
    const trimmed = html.trim();
    if (trimmed && !trimmed.startsWith("<")) {
      const withBreaks = trimmed.replace(/\n/g, "<br>");
      html = `<p>${withBreaks}</p>`;
    }
  }

  // Restore code blocks
  html = html.replace(/%%CODEBLOCK_(\d+)%%/g, (_, index) => {
    return codeBlocks[parseInt(index)] ?? "";
  });

  return html;
}

export function getDefaultTitle(messages: Message[]): string {
  if (messages.length === 0) return "New Chat";
  const firstUserMsg = messages.find((m) => m.role === "user");
  if (!firstUserMsg) return "New Chat";
  const content = firstUserMsg.content.trim();
  // Truncate to first line or 50 chars
  const firstLine = content.split("\n")[0] ?? "";
  return firstLine.length > 50 ? firstLine.slice(0, 47) + "..." : firstLine;
}

export function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: "short" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}


