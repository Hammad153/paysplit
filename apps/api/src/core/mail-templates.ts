const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

export interface EmailTemplateInput {
  title: string;
  paragraphs: string[];
  cta?: { label: string; url: string };
  code?: string;
}

/** Renders a clean transactional email in both HTML and plain-text formats. */
export function renderEmail(template: EmailTemplateInput): { html: string; text: string } {
  const paragraphHtml = template.paragraphs
    .map((line) => `<p style="margin:0 0 14px;line-height:1.55;color:#334155">${escapeHtml(line)}</p>`)
    .join('');

  const codeHtml = template.code
    ? `<div style="font-size:30px;letter-spacing:8px;font-weight:700;color:#0f172a;margin:18px 0">${escapeHtml(template.code)}</div>`
    : '';

  const ctaHtml = template.cta
    ? `<a href="${escapeHtml(template.cta.url)}" style="display:inline-block;background:#2ea3f2;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">${escapeHtml(template.cta.label)}</a>`
    : '';

  const html = [
    '<!doctype html><html><body style="margin:0;background:#f5f8fb;font-family:Inter,Arial,sans-serif">',
    '<div style="max-width:520px;margin:24px auto;background:#fff;border-radius:16px;padding:28px;border:1px solid #e6edf3">',
    '<div style="font-weight:700;font-size:18px;color:#0f172a;margin-bottom:18px">PaySplit</div>',
    `<h1 style="font-size:20px;margin:0 0 14px;color:#0f172a">${escapeHtml(template.title)}</h1>`,
    paragraphHtml,
    codeHtml,
    ctaHtml,
    '<p style="margin:24px 0 0;font-size:12px;color:#94a3b8">You are receiving this because you have a PaySplit account.</p>',
    '</div></body></html>',
  ].join('');

  const textLines = [
    template.title,
    '',
    ...template.paragraphs,
    template.code ? `Code: ${template.code}` : '',
    template.cta ? `${template.cta.label}: ${template.cta.url}` : '',
  ].filter((line) => line !== '');

  return { html, text: textLines.join('\n') };
}
