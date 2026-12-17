const MAX_ADF_DEPTH = 24;
const MAX_TEXT_LEN = 40_000;

export function clipText(input, maxLen = MAX_TEXT_LEN) {
  if (typeof input !== 'string') return '';
  return input.length > maxLen ? input.slice(0, maxLen) : input;
}

export function adfToPlainText(node, depth = 0, out = []) {
  if (!node || depth > MAX_ADF_DEPTH) return out.join(' ');
  if (typeof node === 'string') {
    out.push(node);
    return clipText(out.join(' '));
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      if (out.join(' ').length >= MAX_TEXT_LEN) break;
      adfToPlainText(item, depth + 1, out);
    }
    return clipText(out.join(' '));
  }
  if (typeof node === 'object') {
    if (typeof node.text === 'string') out.push(node.text);
    if (node.attrs && typeof node.attrs.url === 'string') out.push(node.attrs.url);
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (out.join(' ').length >= MAX_TEXT_LEN) break;
        adfToPlainText(child, depth + 1, out);
      }
    }
  }
  return clipText(out.join(' '));
}

export function stripConfluenceHtml(html) {
  if (typeof html !== 'string' || !html) return '';
  const clipped = clipText(html, MAX_TEXT_LEN * 2);
  return clipText(
    clipped
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export function validateJiraIssueKey(key) {
  if (typeof key !== 'string') return null;
  const trimmed = key.trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]{1,15}-[1-9][0-9]{0,7}$/.test(trimmed) ? trimmed : null;
}

export function validateJiraProjectKey(key) {
  if (typeof key !== 'string') return null;
  const trimmed = key.trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]{1,15}$/.test(trimmed) ? trimmed : null;
}

export function extractConfluencePageId(value) {
  if (typeof value !== 'string') return null;
  const direct = value.trim();
  if (/^[0-9]{5,18}$/.test(direct)) return direct;
  const match = direct.match(/\/pages\/([0-9]{5,18})(?:\/|\?|#|$)/i)
    || direct.match(/[?&]pageId=([0-9]{5,18})(?:&|$)/i);
  return match ? match[1] : null;
}

export function extractStoryPoints(text = '', labels = []) {
  const combinedText = String(text || '');
  const tagMatch = combinedText.match(/\[pts\s*:\s*([1-9][0-9]?)\]/i)
    || combinedText.match(/story\s*points?\s*[:=]\s*([1-9][0-9]?)/i);
  if (tagMatch) {
    const val = Number(tagMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 40) return val;
  }
  for (const lbl of Array.isArray(labels) ? labels : []) {
    const m = String(lbl || '').match(/^pts[-_:]?([1-9][0-9]?)$/i);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0 && val <= 40) return val;
    }
  }
  return 3;
}

export function textToAdf(paragraphs) {
  const lines = Array.isArray(paragraphs) ? paragraphs : String(paragraphs || '').split('\n');
  return {
    type: 'doc',
    version: 1,
    content: lines
      .map((line) => String(line || '').trim())
      .filter(Boolean)
      .map((line) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line.slice(0, 4000) }],
      })),
  };
}
