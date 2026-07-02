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

// Comprehensive markdown renderer with support for code blocks, tables, lists, headings, blockquotes, and more
export function renderMarkdown(text: string): string {
  const escaped = sanitizeHtml(text);

  // Extract fenced code blocks and replace with placeholders to protect them
  const codeBlocks: string[] = [];
  let html = escaped.replace(
    /```(\w*)\n([\s\S]*?)```/g,
    (_, lang, code) => {
      const langAttr = lang ? ` data-lang="${sanitizeHtml(lang)}"` : "";
      const langLabel = lang
        ? `<div class="code-lang-label">${sanitizeHtml(lang)}</div>`
        : "";
      const block = `<div class="code-block-wrapper">${langLabel}<pre${langAttr}><code>${code.trim()}</code></pre></div>`;
      codeBlocks.push(block);
      return `%%CODEBLOCK_${codeBlocks.length - 1}%%`;
    },
  );

  // Inline code (must be before other inline formatting)
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Strikethrough
  html = html.replace(/~~([^~]+)~~/g, "<del>$1</del>");

  // Bold
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");

  // Italic
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");

  // Links
  html = html.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
  );

  // Images
  html = html.replace(
    /!\[([^\]]*)\]\(([^)]+)\)/g,
    '<img src="$2" alt="$1" style="max-width:100%;border-radius:8px;margin:8px 0">',
  );

  // Horizontal rules
  html = html.replace(/^---$/gm, "<hr>");

  // Tables: find and extract table sections before paragraph processing
  const tables: string[] = [];
  html = html.replace(
    /\n((?:\|.*?\|\n?)+)/g,
    (match) => {
      const lines = match.trim().split("\n");
      if (lines.length < 2) return match;

      // Check if it looks like a table (has pipes and a separator row)
      const hasSeparator = lines.some(l => /^[\s\|\-\:]+$/.test(l) && l.includes("-"));
      if (!hasSeparator) return match;

      let tableHtml = "<table>\n";
      let headerDone = false;

      for (const row of lines) {
        const trimmed = row.trim();
        if (!trimmed || !trimmed.startsWith("|")) continue;

        // Skip separator row
        if (/^[\s\|\-\:]+$/.test(trimmed) && trimmed.includes("-")) continue;

        const cells = trimmed
          .split("|")
          .filter((_, i, arr) => i > 0 && i < arr.length - 1 || arr.length === 2 && i === 0)
          .map(c => c.trim());

        if (!headerDone) {
          tableHtml += "<thead><tr>" + cells.map(c => `<th>${c}</th>`).join("") + "</tr></thead>\n<tbody>\n";
          headerDone = true;
        } else {
          tableHtml += "<tr>" + cells.map(c => `<td>${c}</td>`).join("") + "</tr>\n";
        }
      }

      tableHtml += "</tbody>\n</table>";
      tables.push(tableHtml);
      return `\n%%TABLE_${tables.length - 1}%%\n`;
    },
  );

  // Headings
  html = html.replace(/^##### (.+)$/gm, "<h5>$1</h5>");
  html = html.replace(/^#### (.+)$/gm, "<h4>$1</h4>");
  html = html.replace(/^### (.+)$/gm, "<h3>$1</h3>");
  html = html.replace(/^## (.+)$/gm, "<h2>$1</h2>");
  html = html.replace(/^# (.+)$/gm, "<h1>$1</h1>");

  // Blockquotes
  html = html.replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>");

  // Unordered lists
  html = html.replace(/^[\*\-] (.+)$/gm, "<li>$1</li>");
  html = html.replace(/(<li>.*<\/li>\n?)+/g, (match) => {
    return "<ul>" + match + "</ul>";
  });

  // Ordered lists
  html = html.replace(/^\d+\. (.+)$/gm, "<li value=''>$1</li>");
  html = html.replace(/(<li value=''>.*<\/li>\n?)+/g, (match) => {
    return "<ol>" + match.replace(/ value=''/g, "") + "</ol>";
  });

  // Paragraphs (double newlines) — safe now since code blocks/tables are placeholders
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

  // Restore tables
  html = html.replace(/%%TABLE_(\d+)%%/g, (_, index) => {
    return tables[parseInt(index)] ?? "";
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


