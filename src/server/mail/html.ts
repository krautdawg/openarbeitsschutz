import { BRAND } from '../../shared/brand.ts';
import type { UiLang } from '../../shared/lang.ts';
import { escapeHtml, linked } from '../../shared/mail.ts';
import { msg } from '../lang/index.ts';

/** Values of src/web/styles/tokens.css, [light, dark]: mail programs read no custom properties. */
const C = { ground: ['#dde3e1', '#131817'], sheet: ['#fbfcfb', '#29312f'], field: ['#c2ccc8', '#1c2321'], ink: ['#18211f', '#eaf0ee'], meta: ['#4e5a56', '#a3b0ab'], onInk: ['#fbfcfb', '#18211f'], paint: ['#8a2f1c', '#d8694b'], onPaint: ['#fff6f2', '#1b0905'] } as const;
const TEXT = "font-family:Overpass,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;";
const HEAD = `${TEXT}font-weight:700;`;
const DARK = `.ground{background:${C.ground[1]}!important}.sheet{background:${C.sheet[1]}!important}.field{background:${C.field[1]}!important;color:${C.ink[1]}!important}.ink,.link a{color:${C.ink[1]}!important}.meta{color:${C.meta[1]}!important}.button{background:${C.ink[1]}!important}.button a{color:${C.onInk[1]}!important}.paint{background:${C.paint[1]}!important}.onpaint{color:${C.onPaint[1]}!important}.slip{border-color:${C.paint[1]}!important}`;

/** The numbers of the weekly mail: what is due now, what has to be cleared up, what comes in the next 30 days. */
export interface Counts { now: number; clarify: number; soon: number }
const COUNTS = ['now', 'clarify', 'soon'] as const;
/** The same numbers as text, one line each, a paragraph of their own; a zero has no line. mailHtml draws them there. */
export const countLines = (lang: UiLang, counts: Counts) => COUNTS.filter((k) => counts[k] > 0).map((k) => msg(lang, `safety.mail.${k}`, { count: counts[k] })).join('\n');

/** Up to three places side by side: slipped sheet, bare primer, sheet drawn back a little (DESIGN.md, "E-Mails"). */
function places(lang: UiLang, counts: Counts) {
  const shown = COUNTS.filter((k) => counts[k] > 0);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;margin:4px 0 20px"><tr>${shown.map((k) => {
    const bare = k === 'clarify';
    const slip = k === 'now' ? 14 : k === 'soon' ? 5 : 0;
    const [cls, color] = bare ? ['onpaint', C.onPaint[0]] : ['ink', C.ink[0]];
    const edge = slip ? `;border-right:${slip}px solid ${C.paint[0]};border-bottom:${slip}px solid ${C.paint[0]}` : '';
    const word = msg(lang, `safety.mail.${k}`, { count: '' }).trim();
    return `<td width="${Math.floor(100 / shown.length)}%" valign="top" style="padding:0 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td class="${bare ? 'paint' : 'sheet slip'}" height="${104 - slip}" style="height:${104 - slip}px;padding:12px 8px 8px 12px;background:${bare ? C.paint[0] : C.sheet[0]}${edge};${TEXT}vertical-align:top"><span class="${cls}" style="font-size:32px;line-height:36px;font-weight:700;color:${color}">${counts[k]}</span><br><span class="${cls}" style="font-size:15px;line-height:20px;color:${color}">${escapeHtml(word)}</span></td></tr></table></td>`;
  }).join('')}</tr></table>`;
}

/** A line that is only a link, "https://…" or "Label: https://…"; with a full stop after it, it stays text. */
const LINK_LINE = /^((?:[^\n]+: )?https?:\/\/\S*[^\s.,;:!?)>])$/gm;

/**
 * The one frame of every mail: logo and name on the rail grey, subject as title, the text straight on the board. Made from
 * the plain text, so both parts always say the same. A line that is only a link into the app (`base`, its address with
 * /app) becomes a button with the address below it; a `letter`, written by a person, stays as written. Only the logo loads.
 */
export function mailHtml(m: { lang: UiLang; subject: string; text: string; base: string; letter?: boolean; counts?: Counts }) {
  const drawn = m.counts && countLines(m.lang, m.counts);
  const prose = (text: string) => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => m.counts && p === drawn ? places(m.lang, m.counts) : `<p class="ink link" style="margin:0 0 16px;${TEXT}font-size:17px;line-height:26px;color:${C.ink[0]};overflow-wrap:anywhere">${linked(p).replace(/<a /g, `<a style="color:${C.ink[0]}" `)}</p>`).join('\n');
  // The capture group puts the link lines at the odd places.
  const parts = m.letter ? [m.text] : m.text.split(LINK_LINE);
  const html = parts.map((part, i) => {
    const [, label, target = ''] = i % 2 ? /^(?:(.+?): )?(https?:\/\/\S+)$/.exec(part)! : [];
    if (!URL.canParse(target) || new URL(target).origin !== new URL(m.base).origin) return prose(part);
    const url = escapeHtml(target);
    return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0"><tr><td class="button" style="border-radius:3px;background:${C.ink[0]};mso-padding-alt:14px 24px"><a href="${url}" style="display:inline-block;padding:14px 24px;mso-padding-alt:0;${TEXT}font-size:17px;line-height:22px;font-weight:700;color:${C.onInk[0]};text-decoration:none">${escapeHtml(label ?? msg(m.lang, 'mail.open'))}</a></td></tr></table>
<p class="meta" style="margin:0 0 24px;${TEXT}font-size:15px;line-height:24px;color:${C.meta[0]};overflow-wrap:anywhere">${url}</p>`;
  });
  return `<!DOCTYPE html>
<html lang="${m.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${escapeHtml(m.subject)}</title>
<style>:root{color-scheme:light dark}@media (prefers-color-scheme:dark){${DARK}}</style></head>
<body class="ground" style="margin:0;padding:0;background:${C.ground[0]}">
<table role="presentation" class="ground" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground[0]}"><tr><td align="center" style="padding:16px 8px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;text-align:left">
<tr><td class="field" style="padding:12px 20px;background:${C.field[0]};${HEAD}font-size:20px;line-height:36px;color:${C.ink[0]}"><img src="${escapeHtml(m.base)}/logo-mail.png" width="36" height="36" alt="" style="border:0;vertical-align:middle;margin-right:12px">${escapeHtml(BRAND.name)}</td></tr>
<tr><td style="padding:28px 4px 0">
<h1 class="ink" style="margin:0 0 20px;${HEAD}font-size:28px;line-height:33px;letter-spacing:-0.01em;color:${C.ink[0]};overflow-wrap:anywhere;text-wrap:balance">${escapeHtml(m.subject)}</h1>
${html.join('\n')}
</td></tr></table></td></tr></table>
</body></html>`;
}
