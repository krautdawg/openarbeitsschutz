/**
 * The XML of a spreadsheet and nothing else: elements, text, CDATA, comments (from openjagdgenossenschaft). A DTD is refused, so there are
 * no entities beyond the five of XML itself, nothing expands and nothing is loaded. Broken XML throws a plain Error; sheet.ts
 * turns it into "damaged".
 */
export interface XmlNode { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const NAMED = new Map([['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"]]);
const broken = () => new Error('broken XML');

function plain(s: string) {
  return s.replace(/&([^;&\s]{0,12};?)/g, (_, body: string) => {
    const name = body.endsWith(';') ? body.slice(0, -1) : '';
    const code = /^#(\d+|x[0-9a-f]+)$/i.exec(name)?.[1];
    const n = code === undefined ? NaN : /^x/i.test(code) ? parseInt(code.slice(1), 16) : Number(code);
    // Half a surrogate pair is no character, and the database refuses it.
    const out = NAMED.get(name) ?? (n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : undefined);
    if (out === undefined) throw broken();
    return out;
  });
}

export function readXml(text: string): XmlNode {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const open = [root];
  let at = 0;
  const until = (mark: string, from: number) => {
    const end = text.indexOf(mark, from);
    if (end < 0) throw broken();
    return end;
  };
  while (at < text.length) {
    const here = open.at(-1)!;
    if (text[at] !== '<') {
      const next = text.indexOf('<', at);
      const end = next < 0 ? text.length : next;
      here.text += plain(text.slice(at, end));
      at = end;
    } else if (text.startsWith('<!--', at)) at = until('-->', at + 4) + 3;
    else if (text.startsWith('<![CDATA[', at)) {
      const end = until(']]>', at);
      here.text += text.slice(at + 9, end);
      at = end + 3;
    } else if (text.startsWith('<!', at)) throw broken();
    else if (text.startsWith('<?', at)) at = until('?>', at) + 2;
    else {
      const end = until('>', at);
      const m = /^(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w.:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)$/.exec(text.slice(at + 1, end));
      if (!m) throw broken();
      const [, closing, name, attrs, empty] = m as unknown as [string, string, string, string, string];
      if (closing) {
        if (here === root || here.name !== name) throw broken();
        open.pop();
      } else {
        const node: XmlNode = { name, attrs: {}, children: [], text: '' };
        for (const a of attrs.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]!] = plain(a[2] ?? a[3] ?? '');
        here.children.push(node);
        if (!empty) open.push(node);
      }
      at = end + 1;
    }
  }
  if (open.length > 1 || root.children.length !== 1) throw broken();
  return root.children[0]!;
}

/** All elements at a path below a node. */
export const all = (n: XmlNode, path: string): XmlNode[] => path.split('/').reduce<XmlNode[]>((list, name) => list.flatMap((x) => x.children.filter((c) => c.name === name)), [n]);
/** Text of the first element at a path, or ''. */
export const textAt = (n: XmlNode, path: string) => all(n, path)[0]?.text.trim() ?? '';
