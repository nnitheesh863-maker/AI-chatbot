/**
 * Secure Markdown Renderer (XSS-Safe)
 * -----------------------------------
 * Escapes ALL raw HTML before converting markdown syntax to safe DOM markup.
 * AI-generated HTML is never trusted or injected verbatim.
 */

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(url) {
  const trimmed = String(url || "").trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

/**
 * Lightweight, safe tokenizer for code block syntax highlighting.
 * Input MUST already be HTML-escaped.
 */
function highlightCode(escapedCode) {
  const placeholders = [];
  const stash = (cls, text) => {
    const id = `\u0000HL${placeholders.length}\u0000`;
    placeholders.push(`<span class="${cls}">${text}</span>`);
    return id;
  };

  let out = escapedCode
    // Comments
    .replace(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)/g, (m) => stash("tok-cmt", m))
    // Strings (matches HTML-escaped quotes too)
    .replace(/(&quot;(?:\\.|(?!&quot;).)*&quot;|&#39;(?:\\.|(?!&#39;).)*&#39;|`(?:\\.|[^`])*`)/g, (m) => stash("tok-str", m))
    // Numbers
    .replace(/\b(\d+(?:\.\d+)?)\b/g, (m) => stash("tok-num", m))
    // Common keywords
    .replace(
      /\b(const|let|var|function|return|async|await|try|catch|finally|throw|if|else|for|while|of|in|class|extends|import|export|from|default|new|true|false|null|undefined|def|elif|pass|with|as|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE)\b/g,
      (m) => stash("tok-kw", m)
    );

  placeholders.forEach((html, idx) => {
    out = out.replace(`\u0000HL${idx}\u0000`, html);
  });
  return out;
}

function renderInline(rawText) {
  const codeSpans = [];
  // Stash inline code first so markdown inside backticks stays literal
  let text = escapeHtml(rawText).replace(/`([^`\n]+)`/g, (_m, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(`<code>${code}</code>`);
    return token;
  });

  // Safe links [label](https://...)
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
    const unescapedUrl = url.replace(/&amp;/g, "&");
    const safe = sanitizeUrl(unescapedUrl);
    if (!safe) return `${label} (${url})`;
    return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Bold, italic, strikethrough
  text = text
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_\n]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/~~([^~\n]+)~~/g, "<del>$1</del>");

  codeSpans.forEach((html, idx) => {
    text = text.replace(`\u0000CODE${idx}\u0000`, html);
  });

  return text;
}

function renderTable(lines) {
  const splitRow = (line) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const headers = splitRow(lines[0]);
  const rows = lines.slice(2).map(splitRow);

  const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
  const tbody = `<tbody>${rows
    .map((r) => `<tr>${headers.map((_h, i) => `<td>${renderInline(r[i] ?? "")}</td>`).join("")}</tr>`)
    .join("")}</tbody>`;

  return `<table>${thead}${tbody}</table>`;
}

/**
 * Convert untrusted markdown text into safe HTML markup.
 */
export function renderMarkdown(rawMarkdown) {
  const normalized = String(rawMarkdown || "").replace(/\r\n/g, "\n");
  const codeBlocks = [];

  // 1. Extract fenced code blocks before line parsing
  const withoutBlocks = normalized.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, (_m, lang, code) => {
    const cleanLang = escapeHtml((lang || "code").toLowerCase());
    const escaped = escapeHtml(code.replace(/\n$/, ""));
    const highlighted = highlightCode(escaped);
    const token = `\u0000BLOCK${codeBlocks.length}\u0000`;
    codeBlocks.push(
      `<div class="code-block">` +
        `<div class="code-block__header">` +
          `<span>${cleanLang}</span>` +
          `<button class="code-block__copy" type="button" data-copy-code="true" aria-label="Copy code">Copy</button>` +
        `</div>` +
        `<pre><code>${highlighted}</code></pre>` +
      `</div>`
    );
    return `\n${token}\n`;
  });

  const lines = withoutBlocks.split("\n");
  const output = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Stashed code block placeholder
    const blockMatch = trimmed.match(/^\u0000BLOCK(\d+)\u0000$/);
    if (blockMatch) {
      output.push(codeBlocks[Number(blockMatch[1])]);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      output.push("<hr />");
      i++;
      continue;
    }

    // Heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      output.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      output.push(`<blockquote>${quoteLines.map(renderInline).join("<br />")}</blockquote>`);
      continue;
    }

    // Markdown table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:|-]+\|[\s:|-]+\|?\s*$/.test(lines[i + 1])
    ) {
      const tableLines = [lines[i], lines[i + 1]];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|")) {
        tableLines.push(lines[i]);
        i++;
      }
      output.push(renderTable(tableLines));
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ""))}</li>`);
        i++;
      }
      output.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      output.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (
        !t ||
        /^\u0000BLOCK\d+\u0000$/.test(t) ||
        /^#{1,4}\s+/.test(t) ||
        t.startsWith(">") ||
        /^[-*+]\s+/.test(t) ||
        /^\d+\.\s+/.test(t) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(t)
      ) {
        break;
      }
      paraLines.push(renderInline(lines[i]));
      i++;
    }
    output.push(`<p>${paraLines.join("<br />")}</p>`);
  }

  return output.join("");
}
