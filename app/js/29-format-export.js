/* ═══════════════════════════════════════════════════════════════
   v4.60.0 · 套模板出稿（Word / PDF）
   导入一份样例 .docx → 识别页面/字体/字号/行距/缩进/对齐 → 把当前译文重排导出。
   纯本地、零后端、不改文字内容；生成前后做文本完整性校验，不丢文段。
   ═══════════════════════════════════════════════════════════════ */
const LS_DOCFMT = 'tp.docfmt';
const FMT_WNS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const FMT_JSZIP_URLS = [
  'https://registry.npmmirror.com/jszip/3.10.1/files/dist/jszip.min.js',
  'https://cdn.bootcdn.net/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',
  'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js'
];
let FMT_TPL = load(LS_DOCFMT, null);
let FMT_BUSY = false;
let FMT_MODAL_WHERE = 'work';
let FMT_DEFAULT_CACHE = null;

/* ── XML 小工具 ── */
function fmtChildEls(el){
  const out = [];
  if(!el) return out;
  for(let i = 0; i < el.childNodes.length; i++){
    if(el.childNodes[i].nodeType === 1) out.push(el.childNodes[i]);
  }
  return out;
}
function fmtKids(el, localName){
  const out = [];
  if(!el) return out;
  for(let i = 0; i < el.childNodes.length; i++){
    const n = el.childNodes[i];
    if(n.nodeType === 1 && (n.localName === localName || n.nodeName === 'w:' + localName)) out.push(n);
  }
  return out;
}
function fmtFirstKid(el, localName){
  const a = fmtKids(el, localName);
  return a.length ? a[0] : null;
}
function fmtDesc(root, localName){
  const out = [];
  if(!root || !root.getElementsByTagName) return out;
  const list = root.getElementsByTagName('*');
  for(let i = 0; i < list.length; i++){
    const n = list[i];
    if(n.localName === localName || n.nodeName === 'w:' + localName) out.push(n);
  }
  return out;
}
function fmtFirstDesc(root, localName){
  const a = fmtDesc(root, localName);
  return a.length ? a[0] : null;
}
function fmtAttr(el, name){
  if(!el) return null;
  let v = null;
  try { v = el.getAttribute('w:' + name); } catch(e) {}
  if(v !== null) return v;
  try { v = el.getAttribute(name); } catch(e) {}
  if(v !== null) return v;
  if(el.attributes){
    for(let i = 0; i < el.attributes.length; i++){
      const a = el.attributes[i];
      if(a.localName === name || a.name === name || a.name === 'w:' + name) return a.value;
    }
  }
  return null;
}
function fmtParseXml(str, label){
  const doc = new DOMParser().parseFromString(str || '', 'application/xml');
  if(!doc || !doc.documentElement) throw new Error((label || 'XML') + ' 无法解析');
  if(doc.documentElement.localName === 'parsererror' || doc.getElementsByTagName('parsererror').length){
    throw new Error((label || 'XML') + ' 格式有误，无法解析');
  }
  return doc;
}
function fmtSerializeEl(el){
  if(!el) return '';
  let s = new XMLSerializer().serializeToString(el);
  s = s.replace(/\s+xmlns:w="[^"]*"/g, '');
  return s;
}
function fmtRemoveLocal(root, names){
  if(!root) return;
  const list = root.getElementsByTagName('*');
  const arr = [];
  for(let i = 0; i < list.length; i++) arr.push(list[i]);
  for(const el of arr){
    if(names.indexOf(el.localName) >= 0 && el.parentNode) el.parentNode.removeChild(el);
  }
}
function fmtEscXml(s){
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}
function fmtNum(n){
  const v = Number(n);
  if(!isFinite(v)) return '0';
  return String(Math.round(v * 1000) / 1000);
}

/* ── 主题 / 样式解析 ── */
function fmtThemeFont(theme, val){
  if(!val || !theme) return null;
  const s = String(val);
  const which = s.indexOf('major') === 0 ? 'major' : (s.indexOf('minor') === 0 ? 'minor' : null);
  if(!which) return null;
  const t = theme[which] || {};
  if(/eastasia/i.test(s)) return t.ea || t.latin || null;
  if(/hansi|ascii/i.test(s)) return t.latin || null;
  if(/cs/i.test(s)) return t.cs || null;
  return null;
}
function fmtParseTheme(xml){
  const res = { major:{ latin:'', ea:'', cs:'' }, minor:{ latin:'', ea:'', cs:'' } };
  if(!xml) return res;
  try{
    const doc = fmtParseXml(xml, '主题');
    const scheme = fmtFirstDesc(doc, 'fontScheme') || doc.documentElement;
    for(const pair of [['majorFont','major'], ['minorFont','minor']]){
      const node = fmtFirstDesc(scheme, pair[0]);
      if(!node) continue;
      const key = pair[1];
      const latinEl = fmtFirstDesc(node, 'latin');
      const eaEl = fmtFirstDesc(node, 'ea');
      const csEl = fmtFirstDesc(node, 'cs');
      res[key].latin = latinEl ? (fmtAttr(latinEl, 'typeface') || '') : '';
      res[key].ea = eaEl ? (fmtAttr(eaEl, 'typeface') || '') : '';
      res[key].cs = csEl ? (fmtAttr(csEl, 'typeface') || '') : '';
      if(!res[key].ea){
        for(const f of fmtDesc(node, 'font')){
          const script = fmtAttr(f, 'script') || '';
          if(script === 'Hans' || script === 'Hant'){ res[key].ea = fmtAttr(f, 'typeface') || ''; break; }
        }
      }
    }
  }catch(e){}
  return res;
}
function fmtParseStyles(stylesXml){
  const ctx = { docPPr:null, docRPr:null, styles:{}, defaultParaId:null };
  if(!stylesXml) return ctx;
  let root;
  try { root = fmtParseXml(stylesXml, '样式').documentElement; } catch(e) { return ctx; }
  const dd = fmtFirstKid(root, 'docDefaults');
  if(dd){
    const pdd = fmtFirstKid(dd, 'pPrDefault');
    const rdd = fmtFirstKid(dd, 'rPrDefault');
    if(pdd) ctx.docPPr = fmtFirstKid(pdd, 'pPr');
    if(rdd) ctx.docRPr = fmtFirstKid(rdd, 'rPr');
  }
  for(const st of fmtKids(root, 'style')){
    const id = fmtAttr(st, 'styleId');
    if(!id) continue;
    const nameEl = fmtFirstKid(st, 'name');
    const basedEl = fmtFirstKid(st, 'basedOn');
    const obj = {
      id: id,
      type: fmtAttr(st, 'type') || 'paragraph',
      name: nameEl ? fmtAttr(nameEl, 'val') : '',
      basedOn: basedEl ? fmtAttr(basedEl, 'val') : null,
      isDefault: (fmtAttr(st, 'default') === '1' || fmtAttr(st, 'default') === 'true'),
      pPr: fmtFirstKid(st, 'pPr'),
      rPr: fmtFirstKid(st, 'rPr')
    };
    ctx.styles[id] = obj;
    if(obj.isDefault && obj.type === 'paragraph') ctx.defaultParaId = id;
  }
  if(!ctx.defaultParaId){
    for(const id in ctx.styles){
      const s = ctx.styles[id];
      if(s.type === 'paragraph' && /^normal$/i.test(String(s.name || '').trim())){ ctx.defaultParaId = id; break; }
    }
  }
  return ctx;
}
function fmtNewRPr(){
  return { latin:null, eastAsia:null, cs:null, size:null, bold:false, italic:false, color:null };
}
function fmtNewPPr(){
  return { align:null, before:null, after:null, beforeLines:null, afterLines:null,
    line:null, lineRule:null, firstLine:null, firstLineChars:null, hanging:null, hangingChars:null,
    left:null, leftChars:null, right:null, rightChars:null, outlineLvl:null, keepNext:false };
}
function fmtApplyRPr(acc, el, theme){
  if(!el) return;
  for(const ch of fmtChildEls(el)){
    const n = ch.localName || '';
    if(n === 'rFonts'){
      const latinTheme = fmtAttr(ch, 'asciiTheme') || fmtAttr(ch, 'hAnsiTheme') || fmtAttr(ch, 'ascii') && null;
      let f = null;
      if(latinTheme && !/^[A-Za-z ]+$/.test(latinTheme) === false){ /* noop */ }
      const lt = fmtAttr(ch, 'asciiTheme') || fmtAttr(ch, 'hAnsiTheme');
      if(lt){ f = fmtThemeFont(theme, lt); if(f) acc.latin = f; }
      const lf = fmtAttr(ch, 'ascii') || fmtAttr(ch, 'hAnsi');
      if(lf) acc.latin = lf;
      const et = fmtAttr(ch, 'eastAsiaTheme');
      if(et){ f = fmtThemeFont(theme, et); if(f) acc.eastAsia = f; }
      const ef = fmtAttr(ch, 'eastAsia');
      if(ef) acc.eastAsia = ef;
      const ct = fmtAttr(ch, 'csTheme');
      if(ct){ f = fmtThemeFont(theme, ct); if(f) acc.cs = f; }
      const cf = fmtAttr(ch, 'cs');
      if(cf) acc.cs = cf;
    } else if(n === 'b'){
      const v = fmtAttr(ch, 'val');
      acc.bold = (v === null || !/^(0|false|off)$/i.test(v));
    } else if(n === 'i'){
      const v = fmtAttr(ch, 'val');
      acc.italic = (v === null || !/^(0|false|off)$/i.test(v));
    } else if(n === 'sz'){
      const v = parseFloat(fmtAttr(ch, 'val'));
      if(isFinite(v) && v > 0) acc.size = v / 2;
    } else if(n === 'color'){
      const v = fmtAttr(ch, 'val');
      if(v && /^[0-9a-fA-F]{6}$/.test(v)) acc.color = '#' + v;
      else if(v && String(v).toLowerCase() === 'auto') acc.color = '#000000';
    }
  }
}
function fmtApplyPPr(acc, el){
  if(!el) return;
  for(const ch of fmtChildEls(el)){
    const n = ch.localName || '';
    if(n === 'jc'){
      const v = fmtAttr(ch, 'val');
      if(v) acc.align = v;
    } else if(n === 'spacing'){
      const b = fmtAttr(ch, 'before'); if(b != null && b !== '') acc.before = parseFloat(b);
      const a = fmtAttr(ch, 'after'); if(a != null && a !== '') acc.after = parseFloat(a);
      const bl = fmtAttr(ch, 'beforeLines'); if(bl != null && bl !== '') acc.beforeLines = parseFloat(bl);
      const al = fmtAttr(ch, 'afterLines'); if(al != null && al !== '') acc.afterLines = parseFloat(al);
      const l = fmtAttr(ch, 'line'); if(l != null && l !== '') acc.line = parseFloat(l);
      const lr = fmtAttr(ch, 'lineRule'); if(lr) acc.lineRule = lr;
    } else if(n === 'ind'){
      let l = fmtAttr(ch, 'left'); if(l == null || l === '') l = fmtAttr(ch, 'start');
      if(l != null && l !== '') acc.left = parseFloat(l);
      let r = fmtAttr(ch, 'right'); if(r == null || r === '') r = fmtAttr(ch, 'end');
      if(r != null && r !== '') acc.right = parseFloat(r);
      const lc = fmtAttr(ch, 'leftChars'); if(lc != null && lc !== '') acc.leftChars = parseFloat(lc);
      const rc = fmtAttr(ch, 'rightChars'); if(rc != null && rc !== '') acc.rightChars = parseFloat(rc);
      const fl = fmtAttr(ch, 'firstLine'); if(fl != null && fl !== '') acc.firstLine = parseFloat(fl);
      const flc = fmtAttr(ch, 'firstLineChars'); if(flc != null && flc !== '') acc.firstLineChars = parseFloat(flc);
      const hg = fmtAttr(ch, 'hanging'); if(hg != null && hg !== '') acc.hanging = parseFloat(hg);
      const hgc = fmtAttr(ch, 'hangingChars'); if(hgc != null && hgc !== '') acc.hangingChars = parseFloat(hgc);
    } else if(n === 'outlineLvl'){
      const v = parseFloat(fmtAttr(ch, 'val'));
      if(isFinite(v)) acc.outlineLvl = v;
    } else if(n === 'keepNext'){
      const v = fmtAttr(ch, 'val');
      acc.keepNext = (v === null || !/^(0|false|off)$/i.test(v));
    }
  }
}

function fmtStyleChain(ctx, styleId){
  const chain = [];
  const seen = {};
  let id = styleId;
  while(id && ctx.styles[id] && !seen[id]){
    seen[id] = 1;
    chain.push(ctx.styles[id]);
    id = ctx.styles[id].basedOn;
  }
  chain.reverse();
  return chain;
}
function fmtApplyPPrStyleChain(acc, styleId, ctx){
  for(const st of fmtStyleChain(ctx, styleId)){
    if(st.pPr) fmtApplyPPr(acc, st.pPr);
  }
}
function fmtApplyRPrStyleChain(acc, styleId, ctx, theme){
  for(const st of fmtStyleChain(ctx, styleId)){
    if(st.rPr) fmtApplyRPr(acc, st.rPr, theme);
  }
}
function fmtFindHeadingStyleId(level, ctx){
  for(const id in ctx.styles){
    const st = ctx.styles[id];
    if(st.type !== 'paragraph') continue;
    const nm = String(st.name || '') + ' ' + String(id || '');
    const m = nm.match(/(?:heading|标题)\s*([1-6])/i);
    if(m && parseInt(m[1], 10) === level) return id;
  }
  return null;
}
function fmtParaText(pEl){
  let t = '';
  for(const el of fmtDesc(pEl, 't')) t += (el.textContent || '');
  return t;
}
function fmtHeadingLevelOfP(pEl, ctx){
  const pPr = fmtFirstKid(pEl, 'pPr');
  if(!pPr) return 0;
  const ps = fmtFirstKid(pPr, 'pStyle');
  if(ps){
    const id = fmtAttr(ps, 'val');
    if(id){
      const st = ctx.styles[id];
      const nm = String((st && st.name) || '') + ' ' + String(id || '');
      const m = nm.match(/(?:heading|标题)\s*([1-6])/i);
      if(m) return Math.min(parseInt(m[1], 10), 3);
    }
  }
  const ol = fmtFirstKid(pPr, 'outlineLvl');
  if(ol){
    const lv = parseInt(fmtAttr(ol, 'val'), 10);
    if(isFinite(lv) && lv >= 0 && lv <= 8) return Math.min(lv + 1, 3);
  }
  return 0;
}
function fmtLineLabel(pp){
  if(pp.line == null || !isFinite(pp.line)) return '';
  if(pp.lineRule === 'exact') return fmtNum(pp.line / 20) + ' 磅固定行距';
  if(pp.lineRule === 'atLeast') return '至少 ' + fmtNum(pp.line / 20) + ' 磅行距';
  return fmtNum(Math.round(pp.line / 240 * 100) / 100) + ' 倍行距';
}
function fmtToPdfStyle(pp, rp, theme){
  const fontSize = (isFinite(rp.size) && rp.size > 0) ? rp.size : 10.5;
  const latin = rp.latin || (theme.minor && theme.minor.latin) || 'Times New Roman';
  const eastAsia = rp.eastAsia || (theme.minor && theme.minor.ea) || '宋体';
  const color = rp.color || '#000000';
  let align = String(pp.align || 'left').toLowerCase();
  if(align === 'start') align = 'left';
  else if(align === 'end') align = 'right';
  else if(align === 'distribute' || align === 'both') align = 'both';
  else if(align !== 'center' && align !== 'right') align = 'left';
  let lineHeight;
  if(pp.line != null && pp.lineRule === 'exact') lineHeight = pp.line / 20;
  else if(pp.line != null && pp.lineRule === 'atLeast') lineHeight = Math.max(fontSize * 1.2, pp.line / 20);
  else if(pp.line != null) lineHeight = (pp.line / 240) * fontSize * 1.35;
  else lineHeight = fontSize * 1.35;
  if(!isFinite(lineHeight) || lineHeight <= 0) lineHeight = fontSize * 1.35;
  let before = 0;
  if(pp.beforeLines != null && isFinite(pp.beforeLines)) before = pp.beforeLines / 100 * fontSize * 1.35;
  else if(pp.before != null && isFinite(pp.before)) before = pp.before / 20;
  let after = 0;
  if(pp.afterLines != null && isFinite(pp.afterLines)) after = pp.afterLines / 100 * fontSize * 1.35;
  else if(pp.after != null && isFinite(pp.after)) after = pp.after / 20;
  if(!isFinite(before) || before < 0) before = 0;
  if(!isFinite(after) || after < 0) after = 0;
  let firstLine = 0;
  if(pp.firstLineChars != null && pp.firstLineChars) firstLine = pp.firstLineChars / 100 * fontSize;
  else if(pp.firstLine != null && pp.firstLine) firstLine = pp.firstLine / 20;
  if(pp.hangingChars != null && pp.hangingChars) firstLine = -pp.hangingChars / 100 * fontSize;
  else if(pp.hanging != null && pp.hanging) firstLine = -pp.hanging / 20;
  let left = 0;
  if(pp.leftChars != null && pp.leftChars) left = pp.leftChars / 100 * fontSize;
  else if(pp.left != null && pp.left) left = pp.left / 20;
  let right = 0;
  if(pp.rightChars != null && pp.rightChars) right = pp.rightChars / 100 * fontSize;
  else if(pp.right != null && pp.right) right = pp.right / 20;
  if(!isFinite(left) || left < 0) left = 0;
  if(!isFinite(right) || right < 0) right = 0;
  return { fontLatin:latin, fontEastAsia:eastAsia, fontSize:fontSize, bold:!!rp.bold, italic:!!rp.italic,
    color:color, align:align, firstLine:firstLine, left:left, right:right, before:before, after:after,
    lineHeight:lineHeight, keepNext:!!pp.keepNext, lineLabel:fmtLineLabel(pp) };
}
function fmtResolveParagraph(pEl, ctx, theme){
  const pPrEl = fmtFirstKid(pEl, 'pPr');
  let pStyleId = null;
  if(pPrEl){
    const ps = fmtFirstKid(pPrEl, 'pStyle');
    if(ps) pStyleId = fmtAttr(ps, 'val');
  }
  const pp = fmtNewPPr();
  fmtApplyPPr(pp, ctx.docPPr);
  if(ctx.defaultParaId) fmtApplyPPrStyleChain(pp, ctx.defaultParaId, ctx);
  if(pStyleId && pStyleId !== ctx.defaultParaId) fmtApplyPPrStyleChain(pp, pStyleId, ctx);
  fmtApplyPPr(pp, pPrEl);
  const rp = fmtNewRPr();
  fmtApplyRPr(rp, ctx.docRPr, theme);
  if(ctx.defaultParaId) fmtApplyRPrStyleChain(rp, ctx.defaultParaId, ctx, theme);
  if(pStyleId && pStyleId !== ctx.defaultParaId) fmtApplyRPrStyleChain(rp, pStyleId, ctx, theme);
  const runs = fmtDesc(pEl, 'r');
  let bestRun = null, bestLen = -1;
  for(const r of runs){
    let len = 0;
    for(const t of fmtDesc(r, 't')) len += (t.textContent || '').length;
    if(len > bestLen){ bestLen = len; bestRun = r; }
  }
  if(bestRun){
    const rPrEl = fmtFirstKid(bestRun, 'rPr');
    if(rPrEl){
      const rs = fmtFirstKid(rPrEl, 'rStyle');
      if(rs){
        const sid = fmtAttr(rs, 'val');
        if(sid) fmtApplyRPrStyleChain(rp, sid, ctx, theme);
      }
      fmtApplyRPr(rp, rPrEl, theme);
    }
  } else if(pPrEl){
    const pmr = fmtFirstKid(pPrEl, 'rPr');
    if(pmr) fmtApplyRPr(rp, pmr, theme);
  }
  return fmtToPdfStyle(pp, rp, theme);
}
function fmtResolveStyleOnly(styleId, ctx, theme){
  const xml = '<w:p xmlns:w="' + FMT_WNS + '"><w:pPr>' +
    (styleId ? '<w:pStyle w:val="' + fmtEscXml(styleId) + '"/>' : '') +
    '</w:pPr><w:r><w:t>x</w:t></w:r></w:p>';
  const doc = fmtParseXml(xml, '样式');
  return fmtResolveParagraph(doc.documentElement, ctx, theme);
}
function fmtParsePage(sectEl){
  const page = { w: 11906 / 20, h: 16838 / 20, margin: { top: 72, right: 72, bottom: 72, left: 72 } };
  if(!sectEl) return page;
  const sz = fmtFirstKid(sectEl, 'pgSz');
  if(sz){
    const w = parseFloat(fmtAttr(sz, 'w'));
    const h = parseFloat(fmtAttr(sz, 'h'));
    if(isFinite(w) && w > 0) page.w = w / 20;
    if(isFinite(h) && h > 0) page.h = h / 20;
  }
  const pm = fmtFirstKid(sectEl, 'pgMar');
  if(pm){
    for(const k of ['top', 'right', 'bottom', 'left']){
      const v = parseFloat(fmtAttr(pm, k));
      if(isFinite(v)) page.margin[k] = Math.max(0, v / 20);
    }
  }
  return page;
}
function fmtCm(pt){ return fmtNum(pt / 72 * 2.54); }
function fmtPageSummary(page){
  const mmW = Math.round(page.w / 72 * 25.4);
  const mmH = Math.round(page.h / 72 * 25.4);
  let name = '';
  if(Math.abs(mmW - 210) <= 2 && Math.abs(mmH - 297) <= 2) name = 'A4';
  else if(Math.abs(mmW - 148) <= 2 && Math.abs(mmH - 210) <= 2) name = 'A5';
  else if(Math.abs(mmW - 176) <= 3 && Math.abs(mmH - 250) <= 3) name = 'B5';
  else if(Math.abs(mmW - 216) <= 2 && Math.abs(mmH - 279) <= 2) name = 'Letter';
  return { name: name, mmW: mmW, mmH: mmH };
}
function fmtNormZipPath(basePath, target){
  let t = String(target || '').replace(/\\/g, '/');
  if(t.charAt(0) === '/') return t.slice(1);
  const dir = basePath.split('/').slice(0, -1);
  const segs = (dir.join('/') + '/' + t).split('/');
  const out = [];
  for(const s of segs){
    if(!s || s === '.') continue;
    if(s === '..') out.pop();
    else out.push(s);
  }
  return out.join('/');
}
async function fmtReadDocRels(zip){
  const out = {};
  const f = zip.file('word/_rels/document.xml.rels');
  if(!f) return out;
  try{
    const xml = await f.async('string');
    const doc = fmtParseXml(xml, '关系');
    for(const rel of fmtDesc(doc, 'Relationship')){
      const type = String(rel.getAttribute('Type') || '');
      const target = String(rel.getAttribute('Target') || '');
      if(!target || target.indexOf('://') >= 0) continue;
      const short = type.split('/').pop();
      if(['styles','theme','fontTable','settings','numbering'].indexOf(short) >= 0){
        out[short] = fmtNormZipPath('word/document.xml', target);
      }
    }
  }catch(e){}
  return out;
}
function fmtRawFormatFromP(p){
  const pPrEl = fmtFirstKid(p, 'pPr');
  let pPrXml = '';
  if(pPrEl){
    const c = pPrEl.cloneNode(true);
    fmtRemoveLocal(c, ['sectPr', 'numPr', 'pageBreakBefore', 'framePr']);
    pPrXml = fmtSerializeEl(c);
  }
  let bestR = null, bestLen = -1;
  for(const r of fmtDesc(p, 'r')){
    let len = 0;
    for(const t of fmtDesc(r, 't')) len += (t.textContent || '').length;
    if(len > bestLen){ bestLen = len; bestR = r; }
  }
  let rPrXml = '';
  if(bestR){
    const rPrEl = fmtFirstKid(bestR, 'rPr');
    if(rPrEl){
      const c = rPrEl.cloneNode(true);
      fmtRemoveLocal(c, ['rPrChange', 'vanish', 'webHidden']);
      rPrXml = fmtSerializeEl(c);
    }
  }
  return { pPr: pPrXml, rPr: rPrXml };
}
async function fmtParseTemplateBuffer(buf, fileName){
  if(!window.JSZip) await loadLib('JSZip', FMT_JSZIP_URLS);
  let zip;
  try { zip = await window.JSZip.loadAsync(buf); }
  catch(e){ throw new Error('不是有效的 Word 文档（请上传 .docx 格式文件）'); }
  const docEntry = zip.file('word/document.xml');
  if(!docEntry) throw new Error('不是有效的 Word 文档（缺少正文 word/document.xml）');
  const docXml = await docEntry.async('string');
  const doc = fmtParseXml(docXml, 'Word 正文');
  const rootEl = doc.documentElement;
  let rootOpen = '<w:document xmlns:w="' + FMT_WNS + '">';
  const mo = docXml.match(/<[A-Za-z0-9_]+:document\b[^>]*>/) || docXml.match(/<document\b[^>]*>/);
  if(mo) rootOpen = mo[0];
  const body = fmtFirstDesc(rootEl, 'body');
  if(!body) throw new Error('Word 文档缺少正文 body');
  let sectEl = fmtFirstKid(body, 'sectPr');
  if(!sectEl){
    const ss = fmtDesc(body, 'sectPr');
    if(ss.length) sectEl = ss[ss.length - 1];
  }
  let sectXml = '';
  if(sectEl){
    const clone = sectEl.cloneNode(true);
    fmtRemoveLocal(clone, ['headerReference', 'footerReference']);
    sectXml = fmtSerializeEl(clone);
  }
  const relMap = await fmtReadDocRels(zip);
  const parts = {};
  const defs = { styles:'word/styles.xml', theme:'word/theme/theme1.xml', fontTable:'word/fontTable.xml', settings:'word/settings.xml', numbering:'word/numbering.xml' };
  for(const type of Object.keys(defs)){
    const path = relMap[type] || defs[type];
    const f = zip.file(path);
    if(f){
      try { parts[path] = { xml: await f.async('string'), type: type }; } catch(e) {}
    }
  }
  let stylesXml = '';
  let themeXml = '';
  for(const path in parts){
    if(parts[path].type === 'styles') stylesXml = parts[path].xml;
    if(parts[path].type === 'theme') themeXml = parts[path].xml;
  }
  const ctx = fmtParseStyles(stylesXml);
  const theme = fmtParseTheme(themeXml);
  const page = fmtParsePage(sectEl);
  const allP = fmtDesc(rootEl, 'p').filter(function(p){ return fmtParaText(p).trim().length > 0; });
  const directP = fmtKids(body, 'p').filter(function(p){
    return fmtParaText(p).trim().length > 0 && !fmtHeadingLevelOfP(p, ctx);
  });
  const cand = directP.length ? directP : allP.filter(function(p){ return !fmtHeadingLevelOfP(p, ctx); });
  let bodyRep = null, maxLen = -1;
  for(const p of cand){
    const len = fmtParaText(p).trim().length;
    if(len > maxLen){ maxLen = len; bodyRep = p; }
  }
  if(!bodyRep){
    const synth = fmtParseXml('<w:p xmlns:w="' + FMT_WNS + '"><w:r><w:t>样</w:t></w:r></w:p>', '样例');
    bodyRep = synth.documentElement;
  }
  const bodyStyle = fmtResolveParagraph(bodyRep, ctx, theme);
  const bodyRaw = fmtRawFormatFromP(bodyRep);
  const formats = { body: { pPr: bodyRaw.pPr, rPr: bodyRaw.rPr } };
  const pdfStyles = { body: bodyStyle };
  const bodySize = bodyStyle.fontSize;
  for(const lv of [1, 2, 3]){
    let rep = null;
    for(const p of allP){
      if(fmtHeadingLevelOfP(p, ctx) === lv){ rep = p; break; }
    }
    let raw = null, st = null;
    if(rep){
      raw = fmtRawFormatFromP(rep);
      st = fmtResolveParagraph(rep, ctx, theme);
    } else {
      const sid = fmtFindHeadingStyleId(lv, ctx);
      if(sid){
        raw = { pPr: '<w:pPr><w:pStyle w:val="' + fmtEscXml(sid) + '"/></w:pPr>', rPr: '' };
        st = fmtResolveStyleOnly(sid, ctx, theme);
      } else {
        const factor = lv === 1 ? 1.5 : (lv === 2 ? 1.3 : 1.15);
        const newSize = Math.round(bodySize * factor * 2) / 2;
        raw = { pPr: bodyRaw.pPr, rPr: fmtForceSize(fmtForceBold(bodyRaw.rPr), Math.round(newSize * 2)) };
        st = Object.assign({}, bodyStyle, {
          fontSize: newSize, bold: true,
          lineHeight: bodyStyle.lineHeight / (bodySize || 1) * newSize,
          firstLine: 0,
          before: bodyStyle.before + newSize * 0.4,
          after: bodyStyle.after + newSize * 0.2,
          left: 0, right: 0,
          keepNext: true
        });
      }
    }
    formats['h' + lv] = raw;
    pdfStyles['h' + lv] = st;
  }
  const pg = fmtPageSummary(page);
  const lines = [];
  lines.push('页面：' + (pg.name ? pg.name + '（' : '自定义（') + pg.mmW + ' × ' + pg.mmH + ' mm）');
  lines.push('页边距：上 ' + fmtCm(page.margin.top) + ' cm / 下 ' + fmtCm(page.margin.bottom) + ' cm / 左 ' + fmtCm(page.margin.left) + ' cm / 右 ' + fmtCm(page.margin.right) + ' cm');
  const b = bodyStyle;
  lines.push('正文：' + b.fontEastAsia + (b.fontLatin && b.fontLatin !== b.fontEastAsia ? ' / ' + b.fontLatin : '') + ' · ' + fmtNum(b.fontSize) + ' 磅' + (b.bold ? ' · 粗体' : '') + (b.lineLabel ? ' · ' + b.lineLabel : ''));
  if(b.firstLine) lines.push('首行缩进：' + (Math.abs(b.firstLine) / b.fontSize).toFixed(1) + ' 字符');
  lines.push('标题字号：一级 ' + fmtNum(pdfStyles.h1.fontSize) + ' 磅 / 二级 ' + fmtNum(pdfStyles.h2.fontSize) + ' 磅 / 三级 ' + fmtNum(pdfStyles.h3.fontSize) + ' 磅');
  return {
    v: 1,
    fileName: fileName || '样例.docx',
    createdAt: Date.now(),
    rootOpen: rootOpen,
    sectPr: sectXml,
    formats: formats,
    pdf: pdfStyles,
    page: page,
    parts: parts,
    summary: lines.join('\n')
  };
}
function fmtDefaultProfile(){
  if(FMT_DEFAULT_CACHE) return FMT_DEFAULT_CACHE;
  const rootOpen = '<w:document xmlns:w="' + FMT_WNS + '">';
  const sectPr = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>';
  const bodyPPr = '<w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:ind w:firstLineChars="200" w:firstLine="420"/></w:pPr>';
  const bodyRPr = '<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr>';
  function head(lv, pt){
    return {
      pPr: '<w:pPr><w:keepNext/>' + (lv === 1 ? '<w:spacing w:before="240" w:after="120"/>' : '<w:spacing w:before="180" w:after="100"/>') + '</w:pPr>',
      rPr: fmtForceSize(fmtForceBold(bodyRPr), Math.round(pt * 2))
    };
  }
  function pstyle(size, bold, before, after){
    return { fontLatin:'Times New Roman', fontEastAsia:'宋体', fontSize:size, bold:!!bold, italic:false, color:'#000000', align:'left', firstLine:0, left:0, right:0, before:before, after:after, lineHeight: size * 1.35 * 1.5, keepNext:true, lineLabel:'1.5 倍行距' };
  }
  const bodyStyle = { fontLatin:'Times New Roman', fontEastAsia:'宋体', fontSize:10.5, bold:false, italic:false, color:'#000000', align:'left', firstLine:21, left:0, right:0, before:0, after:0, lineHeight: 10.5 * 1.35 * 1.5, keepNext:false, lineLabel:'1.5 倍行距' };
  const stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:styles xmlns:w="' + FMT_WNS + '"><w:docDefaults><w:rPrDefault>' + bodyRPr + '</w:rPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';
  const page = { w: 11906 / 20, h: 16838 / 20, margin: { top: 72, right: 72, bottom: 72, left: 72 } };
  const summary = '页面：A4（210 × 297 mm）\n页边距：上下左右各 2.54 cm\n正文：宋体 / Times New Roman · 10.5 磅 · 1.5 倍行距 · 首行缩进 2 字符\n标题字号：一级 16 磅 / 二级 14 磅 / 三级 12 磅';
  FMT_DEFAULT_CACHE = {
    v: 1, fileName: '默认格式', createdAt: 0,
    rootOpen: rootOpen, sectPr: sectPr,
    formats: { body:{ pPr:bodyPPr, rPr:bodyRPr }, h1:head(1, 16), h2:head(2, 14), h3:head(3, 12) },
    pdf: { body:bodyStyle, h1:pstyle(16, true, 12, 6), h2:pstyle(14, true, 9, 5), h3:pstyle(12, true, 7, 4) },
    page: page,
    parts: { 'word/styles.xml': { xml: stylesXml, type: 'styles' } },
    summary: summary
  };
  return FMT_DEFAULT_CACHE;
}

/* ── 译文文本 → 段落块 ── */
function fmtParseInline(text){
  const s = String(text == null ? '' : text);
  const parts = s.split('**');
  if(parts.length >= 3 && parts.length % 2 === 1){
    const runs = [];
    for(let i = 0; i < parts.length; i++){
      if(parts[i] === '') continue;
      runs.push({ text: parts[i], bold: (i % 2 === 1) });
    }
    if(runs.length) return runs;
  }
  return [{ text: s, bold: false }];
}
function fmtParseMs(text){
  const s = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const lines = s.split('\n');
  const blocks = [];
  for(const raw of lines){
    if(raw.trim() === '') continue;
    const hm = raw.match(/^(#{1,6})\s+(.*)$/);
    if(hm){
      let content = hm[2].replace(/\s+#+\s*$/, '');
      if(content.trim() === '') continue;
      blocks.push({ kind: Math.min(hm[1].length, 3), runs: fmtParseInline(content) });
    } else {
      blocks.push({ kind: 0, runs: fmtParseInline(raw) });
    }
  }
  return blocks;
}
function fmtBlocksStats(blocks){
  let chars = 0;
  for(const b of blocks){
    for(const r of b.runs) chars += r.text.length;
  }
  return { paragraphs: blocks.length, chars: chars };
}

/* ── DOCX 生成 ── */
function fmtForceBold(rPr){
  let out = String(rPr || '');
  out = out.replace(/<w:b\b[^>]*\/>/g, '').replace(/<w:b\b[^>]*>[\s\S]*?<\/w:b>/g, '');
  if(/<\/w:rPr>/.test(out)) return out.replace(/<\/w:rPr>/, '<w:b/></w:rPr>');
  return '<w:rPr><w:b/></w:rPr>' + out;
}
function fmtForceSize(rPr, halfPt){
  let out = String(rPr || '');
  if(!out) out = '<w:rPr></w:rPr>';
  out = out.replace(/<w:sz\b[^>]*\/>/g, '').replace(/<w:szCs\b[^>]*\/>/g, '');
  const tag = '<w:sz w:val="' + halfPt + '"/><w:szCs w:val="' + halfPt + '"/>';
  if(/<\/w:rPr>/.test(out)) return out.replace(/<\/w:rPr>/, tag + '</w:rPr>');
  return '<w:rPr>' + tag + '</w:rPr>' + out;
}
function fmtMakeRun(text, rPr){
  let inner = '';
  const parts = String(text == null ? '' : text).split('\t');
  for(let i = 0; i < parts.length; i++){
    if(i > 0) inner += '<w:tab/>';
    if(parts[i]) inner += '<w:t xml:space="preserve">' + fmtEscXml(parts[i]) + '</w:t>';
  }
  if(!inner) inner = '<w:t xml:space="preserve"></w:t>';
  return '<w:r>' + (rPr || '') + inner + '</w:r>';
}
function fmtBuildDocumentXml(profile, blocks){
  const formats = (profile && profile.formats) || fmtDefaultProfile().formats;
  let bodyInner = '';
  for(const b of blocks){
    const key = b.kind ? ('h' + b.kind) : 'body';
    const f = formats[key] || formats.body || { pPr:'', rPr:'' };
    let p = '<w:p>' + (f.pPr || '');
    const baseRPr = f.rPr || '';
    for(const r of b.runs){
      const rp = r.bold ? fmtForceBold(baseRPr) : baseRPr;
      p += fmtMakeRun(r.text, rp);
    }
    p += '</w:p>';
    bodyInner += p;
  }
  if(!blocks.length) bodyInner = '<w:p/>';
  const rootOpen = (profile && profile.rootOpen) || '<w:document xmlns:w="' + FMT_WNS + '">';
  const sect = (profile && profile.sectPr) || '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
    rootOpen + '<w:body>' + bodyInner + sect + '</w:body></w:document>';
}
async function fmtBuildDocxBlob(profile, blocks){
  if(!profile) profile = fmtDefaultProfile();
  if(!window.JSZip) await loadLib('JSZip', FMT_JSZIP_URLS);
  const zip = new window.JSZip();
  const parts = Object.assign({}, profile.parts || {});
  let hasStyles = false;
  for(const path in parts){ if(parts[path] && parts[path].type === 'styles') hasStyles = true; }
  if(!hasStyles){
    const def = fmtDefaultProfile();
    parts['word/styles.xml'] = def.parts['word/styles.xml'];
  }
  zip.file('word/document.xml', fmtBuildDocumentXml(profile, blocks));
  const rels = [];
  const overrides = ['<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'];
  const ctMap = {
    styles: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
    theme: 'application/vnd.openxmlformats-officedocument.theme+xml',
    fontTable: 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml',
    settings: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
    numbering: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml'
  };
  let rid = 1;
  for(const path of Object.keys(parts)){
    const p = parts[path];
    if(!p || typeof p.xml !== 'string') continue;
    if(path === 'word/document.xml') continue;
    zip.file(path, p.xml);
    const type = p.type || '';
    const target = path.indexOf('word/') === 0 ? path.slice(5) : path;
    rels.push('<Relationship Id="rId' + (rid++) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/' + type + '" Target="' + fmtEscXml(target) + '"/>');
    if(ctMap[type]) overrides.push('<Override PartName="/' + fmtEscXml(path) + '" ContentType="' + ctMap[type] + '"/>');
  }
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' + overrides.join('') + '</Types>';
  const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.join('') + '</Relationships>';
  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rootRels);
  zip.file('word/_rels/document.xml.rels', docRels);
  return await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
}

/* ── PDF 排版引擎（纯本地 Canvas 渲染 + 手写最小 PDF） ── */
function fmtCssFamily(latin, eastAsia){
  const arr = [];
  const push = function(n){ if(n && arr.indexOf(n) < 0) arr.push(n); };
  push(latin); push(eastAsia);
  push('SimSun'); push('宋体'); push('Microsoft YaHei'); push('PingFang SC'); push('Noto Serif CJK SC');
  const ea = String(eastAsia || '');
  const sans = /黑|hei|yahei|sans|等线|dengxian/i.test(ea);
  return arr.map(function(n){ return '"' + String(n).replace(/"/g, '') + '"'; }).join(', ') + ', ' + (sans ? 'sans-serif' : 'serif');
}
function fmtCssFont(style, boldOverride){
  const weight = (style.bold || boldOverride) ? 'bold ' : '';
  const italic = style.italic ? 'italic ' : '';
  return italic + weight + fmtNum(style.fontSize) + 'px ' + fmtCssFamily(style.fontLatin, style.fontEastAsia);
}
function fmtIsCJKCode(cp){
  return (cp >= 0x2E80 && cp <= 0x9FFF) || (cp >= 0xF900 && cp <= 0xFAFF) ||
    (cp >= 0xFF00 && cp <= 0xFFEF) || (cp >= 0x3000 && cp <= 0x303F) ||
    (cp >= 0x20000 && cp <= 0x2FA1F) || (cp >= 0x2000 && cp <= 0x206F);
}
function fmtIsWordChar(cp){
  return (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122) ||
    (cp >= 0x00C0 && cp <= 0x024F) || cp === 95;
}
function fmtTokenizeRuns(runs){
  const tokens = [];
  const push = function(text, bold){ tokens.push({ text: text, bold: !!bold }); };
  for(const run of runs){
    const text = String(run.text == null ? '' : run.text);
    const bold = !!run.bold;
    let i = 0;
    while(i < text.length){
      const ch = text[i];
      if(/\s/.test(ch)){
        let j = i + 1;
        while(j < text.length && /\s/.test(text[j])) j++;
        push(text.slice(i, j), bold);
        i = j;
        continue;
      }
      const cp = text.codePointAt(i);
      const step = cp > 0xFFFF ? 2 : 1;
      if(fmtIsCJKCode(cp) || !fmtIsWordChar(cp)){
        push(text.slice(i, i + step), bold);
        i += step;
      } else {
        let j = i;
        while(j < text.length){
          const cj = text.codePointAt(j);
          const sj = cj > 0xFFFF ? 2 : 1;
          if(fmtIsWordChar(cj)){ j += sj; continue; }
          const c = text[j];
          if((c === "'" || c === '’' || c === '-' || c === '–') && j + 1 < text.length && fmtIsWordChar(text.codePointAt(j + 1))){
            j += 1; continue;
          }
          break;
        }
        if(j === i){ push(text.slice(i, i + step), bold); i += step; }
        else { push(text.slice(i, j), bold); i = j; }
      }
    }
  }
  const closing = '，。、；：！？）》」』】〕〉,.;:!?)]}%‰°';
  const merged = [];
  for(const t of tokens){
    if(t.text.length === 1 && closing.indexOf(t.text) >= 0 && merged.length && !/^\s+$/.test(merged[merged.length - 1].text)){
      merged[merged.length - 1].text += t.text;
    } else {
      merged.push({ text: t.text, bold: t.bold });
    }
  }
  const opening = '（《「『【〔〈([{';
  const out = [];
  for(let k = 0; k < merged.length; k++){
    const t = merged[k];
    if(t.text.length === 1 && opening.indexOf(t.text) >= 0 && k + 1 < merged.length && !/^\s+$/.test(merged[k + 1].text)){
      out.push({ text: t.text + merged[k + 1].text, bold: merged[k + 1].bold });
      k++;
    } else {
      out.push(t);
    }
  }
  return out;
}
function fmtMakeMeasure(ctx, style){
  const cache = {};
  return function(t){
    const bold = !!t.bold;
    const key = (bold ? '1' : '0') + '|' + t.text;
    if(cache[key] != null) return cache[key];
    ctx.font = fmtCssFont(style, bold);
    let w = 0;
    try { w = ctx.measureText(t.text).width; } catch(e){ w = 0; }
    if(!isFinite(w) || w < 0) w = 0;
    cache[key] = w;
    return w;
  };
}
function fmtWrapTokens(tokens, firstWidth, restWidth, style, measure){
  const lines = [];
  let line = [];
  let lineW = 0;
  let avail = firstWidth;
  function trimEnd(){
    while(line.length && /^\s+$/.test(line[line.length - 1].text)){
      const t = line.pop();
      lineW -= (t._w || 0);
    }
  }
  function pushLine(){
    trimEnd();
    if(lineW < 0) lineW = 0;
    lines.push({ tokens: line.slice(), width: lineW, avail: avail });
    line = [];
    lineW = 0;
    avail = restWidth;
  }
  for(const tok of tokens){
    const w = measure(tok);
    tok._w = w;
    const isSpace = /^\s+$/.test(tok.text);
    if(isSpace && line.length === 0) continue;
    if(line.length > 0 && lineW + w > avail + 0.05){
      if(isSpace){ pushLine(); continue; }
      pushLine();
    }
    if(line.length === 0 && w > avail + 0.05){
      const chars = Array.from(tok.text);
      for(const ch of chars){
        const ct = { text: ch, bold: tok.bold };
        ct._w = measure(ct);
        if(line.length > 0 && lineW + ct._w > avail + 0.05) pushLine();
        line.push(ct);
        lineW += ct._w;
      }
      continue;
    }
    line.push(tok);
    lineW += w;
  }
  if(line.length > 0) pushLine();
  if(lines.length) lines[lines.length - 1].last = true;
  return lines;
}
function fmtLayoutPages(blocks, profile){
  if(!profile) profile = fmtDefaultProfile();
  const page = profile.page || fmtDefaultProfile().page;
  const pdf = profile.pdf || fmtDefaultProfile().pdf;
  const W = page.w, H = page.h;
  const M = page.margin || { top:72, right:72, bottom:72, left:72 };
  const contentWidth = Math.max(1, W - M.left - M.right);
  const top = M.top;
  const bottomLimit = H - M.bottom;
  const pages = [];
  let cur = { lines: [] };
  let y = top;
  function newPage(){
    pages.push(cur);
    cur = { lines: [] };
    y = top;
  }
  if(!blocks.length){
    return { pages: [ { lines: [] } ], pageW: W, pageH: H };
  }
  const meas = document.createElement('canvas').getContext('2d');
  const prepared = blocks.map(function(b){
    return { block: b, style: pdf[b.kind ? ('h' + b.kind) : 'body'] || pdf.body };
  });
  for(let bi = 0; bi < prepared.length; bi++){
    const style = prepared[bi].style;
    const firstLine = style.firstLine || 0;
    const left = style.left || 0;
    const right = style.right || 0;
    const availBase = Math.max(1, contentWidth - left - right);
    const firstAvail = Math.max(1, availBase - firstLine);
    const tokens = fmtTokenizeRuns(prepared[bi].block.runs);
    const measure = fmtMakeMeasure(meas, style);
    const lines = fmtWrapTokens(tokens, firstAvail, availBase, style, measure);
    if(style.keepNext && lines.length){
      const headH = (style.before || 0) + lines.length * style.lineHeight;
      let nextLH = 0;
      if(bi + 1 < prepared.length) nextLH = Math.min(prepared[bi + 1].style.lineHeight || style.lineHeight, style.lineHeight * 2);
      if(y > top + 0.5 && y + headH + nextLH > bottomLimit + 0.5) newPage();
    }
    if(y > top + 0.5 && style.before) y += style.before;
    for(let li = 0; li < lines.length; li++){
      const ln = lines[li];
      const lh = style.lineHeight;
      if(y + lh > bottomLimit + 0.5 && y > top + 0.5) newPage();
      const offset = (li === 0 ? firstLine : 0);
      const startX = M.left + left + offset;
      const avail = Math.max(1, availBase - offset);
      cur.lines.push({
        tokens: ln.tokens, width: ln.width, avail: avail,
        startX: startX, y: y, lineHeight: lh, align: style.align,
        style: style, isLast: !!ln.last
      });
      y += lh;
    }
    if(style.after) y += style.after;
  }
  if(cur.lines.length) pages.push(cur);
  else if(!pages.length) pages.push(cur);
  let before = '';
  for(const b of blocks) for(const r of b.runs) before += r.text;
  before = before.replace(/\s+/g, '');
  let after = '';
  for(const pg of pages) for(const ln of pg.lines) for(const t of ln.tokens) after += t.text;
  after = after.replace(/\s+/g, '');
  if(before !== after) throw new Error('排版自检未通过：排版前后文字不一致（可能漏段）');
  return { pages: pages, pageW: W, pageH: H };
}

function fmtDataUrlBytes(url){
  const i = url.indexOf(',');
  const b64 = url.slice(i + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for(let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k);
  return out;
}
async function fmtCanvasJpegBytes(canvas, q){
  if(canvas.toBlob){
    const blob = await new Promise(function(resolve){ canvas.toBlob(function(b){ resolve(b); }, 'image/jpeg', q); });
    if(blob) return new Uint8Array(await blob.arrayBuffer());
  }
  return fmtDataUrlBytes(canvas.toDataURL('image/jpeg', q));
}
function fmtBuildPdfBlob(images, pageW, pageH){
  const enc = new TextEncoder();
  const chunks = [];
  let len = 0;
  function putStr(s){
    const b = enc.encode(s);
    chunks.push(b);
    len += b.length;
  }
  function putBytes(b){
    chunks.push(b);
    len += b.length;
  }
  const offsets = [];
  function startObj(id){
    offsets[id] = len;
    putStr(id + ' 0 obj\n');
  }
  putStr('%PDF-1.4\n');
  putBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
  const n = images.length;
  const infoId = 3 + n * 3;
  startObj(1);
  putStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  const kids = [];
  for(let i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
  startObj(2);
  putStr('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>\nendobj\n');
  const w = fmtNum(pageW);
  const h = fmtNum(pageH);
  for(let i = 0; i < n; i++){
    const pageId = 3 + i * 3;
    const imgId = 4 + i * 3;
    const cId = 5 + i * 3;
    startObj(pageId);
    putStr('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Resources << /XObject << /Im0 ' + imgId + ' 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ' + cId + ' 0 R >>\nendobj\n');
    const contentBytes = enc.encode('q ' + w + ' 0 0 ' + h + ' 0 0 cm /Im0 Do Q\n');
    startObj(cId);
    putStr('<< /Length ' + contentBytes.length + ' >>\nstream\n');
    putBytes(contentBytes);
    putStr('endstream\nendobj\n');
    const img = images[i];
    startObj(imgId);
    putStr('<< /Type /XObject /Subtype /Image /Width ' + img.wPx + ' /Height ' + img.hPx + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.bytes.length + ' >>\nstream\n');
    putBytes(img.bytes);
    putStr('\nendstream\nendobj\n');
  }
  startObj(infoId);
  putStr('<< /Producer (TransProof) /Creator (TransProof) >>\nendobj\n');
  const xrefPos = len;
  let xref = 'xref\n0 ' + (infoId + 1) + '\n0000000000 65535 f \n';
  for(let id = 1; id <= infoId; id++){
    const off = offsets[id] == null ? 0 : offsets[id];
    xref += String(off).padStart(10, '0') + ' 00000 n \n';
  }
  putStr(xref);
  putStr('trailer\n<< /Size ' + (infoId + 1) + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xrefPos + '\n%%EOF\n');
  return new Blob(chunks, { type: 'application/pdf' });
}
async function fmtRenderPdf(blocks, profile, onProgress){
  if(!profile) profile = fmtDefaultProfile();
  const layout = fmtLayoutPages(blocks, profile);
  const pageW = layout.pageW;
  const pageH = layout.pageH;
  const scale = 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const images = [];
  for(let pi = 0; pi < layout.pages.length; pi++){
    const pg = layout.pages[pi];
    canvas.width = Math.max(1, Math.round(pageW * scale));
    canvas.height = Math.max(1, Math.round(pageH * scale));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for(const ln of pg.lines){
      const style = ln.style;
      let x = ln.startX;
      let extra = 0;
      let gapEvery = 0;
      let gapAfterSpace = 0;
      const isJust = (ln.align === 'both' && !ln.isLast && ln.tokens.length > 1);
      if(ln.align === 'center'){
        x = ln.startX + (ln.avail - ln.width) / 2;
      } else if(ln.align === 'right'){
        x = ln.startX + ln.avail - ln.width;
      } else if(isJust){
        extra = ln.avail - ln.width;
        if(extra > 0.3 && extra < style.fontSize * ln.tokens.length * 2){
          let spaces = 0;
          for(const t of ln.tokens){ if(/^\s+$/.test(t.text)) spaces++; }
          if(spaces > 0) gapAfterSpace = extra / spaces;
          else gapEvery = extra / (ln.tokens.length - 1);
        }
      }
      const yy = ln.y + ln.lineHeight / 2;
      for(const t of ln.tokens){
        ctx.font = fmtCssFont(style, t.bold);
        ctx.fillStyle = style.color || '#000000';
        ctx.fillText(t.text, x, yy);
        const tw = (t._w != null ? t._w : ctx.measureText(t.text).width);
        x += tw;
        if(gapAfterSpace && /^\s+$/.test(t.text)) x += gapAfterSpace;
        else if(gapEvery) x += gapEvery;
      }
    }
    const jpeg = await fmtCanvasJpegBytes(canvas, 0.88);
    images.push({ bytes: jpeg, wPx: canvas.width, hPx: canvas.height });
    if(onProgress) onProgress(pi + 1, layout.pages.length);
    await new Promise(function(resolve){ setTimeout(resolve, 0); });
  }
  canvas.width = 1;
  canvas.height = 1;
  const blob = fmtBuildPdfBlob(images, pageW, pageH);
  const st = fmtBlocksStats(blocks);
  return { blob: blob, pages: images.length, paragraphs: st.paragraphs, chars: st.chars };
}

/* ── 模板存取 ── */
function fmtGetTemplate(){
  return (FMT_TPL && FMT_TPL.v === 1) ? FMT_TPL : null;
}
function fmtSetTemplate(tpl){
  save(LS_DOCFMT, tpl);
  const back = load(LS_DOCFMT, null);
  if(!back || back.createdAt !== tpl.createdAt){
    throw new Error('模板保存失败：本地存储空间不足，请换一个小一点的样例文档');
  }
  FMT_TPL = tpl;
}
function fmtClearTemplate(){
  FMT_TPL = null;
  save(LS_DOCFMT, null);
}
async function fmtImportTemplateFile(file){
  if(!file) throw new Error('请选择 .docx 样例文件');
  const name = String(file.name || '样例.docx');
  if(/\.doc$/i.test(name)) throw new Error('这是旧版 .doc 格式，请用 Word 另存为 .docx 再上传');
  if(!/\.docx$/i.test(name)) throw new Error('样例文件请用 .docx 格式的 Word 文档');
  if(file.size > 30 * 1024 * 1024) throw new Error('样例文件太大（超过 30MB），请换一个小一点的 .docx');
  const buf = await file.arrayBuffer();
  const tpl = await fmtParseTemplateBuffer(buf, name);
  fmtSetTemplate(tpl);
  return tpl;
}

/* ── 界面 ── */
function fmtTplInfoHtml(tpl){
  if(!tpl){
    return '<div class="alert w" style="margin:0">还没有导入模板——当前会用默认格式（A4、宋体 10.5 磅、首行缩进 2 字符、1.5 倍行距）。导入一份 .docx 样例文档，就会照它的页面、字体、字号、行距、缩进、对齐来排版。</div>';
  }
  return '<div class="alert i" style="margin:0"><b>当前模板：</b>' + esc(tpl.fileName || '样例.docx') +
    '<div style="margin-top:5px;line-height:1.8">' + esc(tpl.summary || '').replace(/\n/g, '<br>') + '</div></div>';
}
function fmtRenderSettings(){
  const info = document.querySelector('#fmt-set-info');
  if(!info) return;
  info.innerHTML = fmtTplInfoHtml(fmtGetTemplate());
}
function fmtSourceInfo(where){
  let text = '', label = '';
  if(where === 'trans'){
    const raw = String((typeof TS_LAST_OUT !== 'undefined' && TS_LAST_OUT) ? TS_LAST_OUT : '');
    let t = '';
    try { t = (typeof extractTransText === 'function') ? extractTransText(raw) : ''; } catch(e) {}
    text = t || raw;
    label = t ? '翻译译文（全部章节）' : '翻译输出';
  } else {
    const out = String((typeof LAST_OUT !== 'undefined' && LAST_OUT) ? LAST_OUT : '');
    let p = '';
    try { p = (typeof extractProofText === 'function') ? extractProofText(out) : ''; } catch(e) {}
    if(p){ text = p; label = '校对「修订后译文」'; }
    else if(out.trim()){
      let t = '';
      try { t = (typeof extractTransText === 'function') ? extractTransText(out) : ''; } catch(e) {}
      text = t || out;
      label = '校对输出';
    } else {
      const dstEl = document.querySelector('#dst');
      if(dstEl && dstEl.value.trim()){ text = dstEl.value; label = '译文框'; }
    }
  }
  return { text: String(text || '').trim(), label: label || '（无）' };
}
function fmtSetModalStatus(text){
  const el = document.querySelector('#fmt-status');
  if(el) el.textContent = text || '';
}
function fmtGenBtnState(disabled){
  const sel = ['#fmt-gen-docx', '#fmt-gen-pdf', '#out-docx', '#out-pdf'];
  for(const s of sel){
    const b = document.querySelector(s);
    if(b) b.disabled = !!disabled;
  }
}
function fmtStamp(){
  const d = new Date();
  const p = function(n){ return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
}
function fmtBaseName(where){
  let f = null;
  try {
    if(where === 'trans' && typeof TS_FILES !== 'undefined' && TS_FILES && TS_FILES.src) f = TS_FILES.src;
    if(!f && typeof __TP_FILES !== 'undefined' && __TP_FILES){
      f = __TP_FILES.dst || __TP_FILES.src || null;
    }
  } catch(e) {}
  let base = f && f.fileName ? String(f.fileName).replace(/\.[^.]+$/, '') : '';
  base = base.replace(/[\\\/:*?"<>|\s]+/g, '_').replace(/^_+|_+$/g, '');
  return base || '译文';
}
function fmtCleanFileName(name){
  let s = String(name || '').trim();
  s = s.replace(/[\\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').replace(/^_+|_+$/g, '').replace(/\.+$/g, '');
  return s;
}
function fmtDefaultStem(where){
  return (where === 'work' ? '校对稿_' : '译文_') + fmtBaseName(where) + '_' + fmtStamp();
}
function fmtOutName(where, ext, custom){
  let base = fmtCleanFileName(custom);
  if(!base) base = fmtDefaultStem(where);
  else base = base.replace(/\.(docx|pdf|md)$/i, '');
  return base + ext;
}
function fmtWorkspaceSections(where){
  let list = [];
  let proofText = '';
  try {
    if(where === 'work'){
      proofText = String((typeof LAST_OUT !== 'undefined' && LAST_OUT) ? LAST_OUT : '');
      const md = proofText;
      if(md.trim()){
        list = (typeof splitSections === 'function') ? splitSections(md) : [{ title: '全文', content: md.trim() }];
        list.forEach(function(s){ s.checked = true; });
      }
      // v4.67.0：把校对生成的「译者注 · 术语」也纳入文档生成，作为可勾选/复制/导出的独立一节
      if(typeof TranslatorNotes !== 'undefined' && typeof TranslatorNotes.current === 'function'){
        const srcEl = document.querySelector('#src');
        const dstEl = document.querySelector('#dst');
        const notes = TranslatorNotes.current(proofText, srcEl ? srcEl.value : '', dstEl ? dstEl.value : '');
        if(notes && notes.length){
          const mdNotes = (typeof TranslatorNotes.toMarkdown === 'function') ? TranslatorNotes.toMarkdown(notes) : '';
          if(mdNotes.trim()){
            list.push({
              title: '译者注 · 术语（' + notes.length + ' 条）',
              content: mdNotes.trim(),
              checked: true,
              notes: true
            });
          }
        }
      }
    } else {
      const raw = String((typeof TS_LAST_OUT !== 'undefined' && TS_LAST_OUT) ? TS_LAST_OUT : '');
      let body = '';
      try { body = (typeof extractTransText === 'function') ? extractTransText(raw) : ''; } catch(e){}
      body = String(body || '').trim();
      if(body) list.push({ title: '译文正文', content: body, checked: true });
      const rawText = String(raw || '').trim();
      if(rawText && rawText !== body) list.push({ title: '完整翻译输出（含译注建议）', content: rawText, checked: false });
    }
  } catch(e){}
  if(!list.length){
    const s = fmtSourceInfo(where);
    if(s.text) list.push({ title: s.label || '输出全文', content: s.text, checked: true });
  }
  return list;
}
function fmtWorkspaceStatus(msg){
  const el = document.querySelector('#fmt-status');
  if(el) el.textContent = msg || '';
}
async function fmtGenerateDocx(where, opts){
  opts = opts || {};
  if(FMT_BUSY){ toast('正在生成，请稍等…', 'w'); return; }
  const src = fmtSourceInfo(where);
  const text = (opts.text !== undefined && opts.text !== null) ? String(opts.text) : src.text;
  const blocks = text.trim() ? fmtParseMs(text) : [];
  if(!blocks.length){ toast('没有可导出的译文：请先完成翻译或校对', 'e'); return; }
  FMT_BUSY = true;
  fmtGenBtnState(true);
  fmtWorkspaceStatus('正在生成 Word…');
  try {
    const profile = fmtGetTemplate() || fmtDefaultProfile();
    const blob = await fmtBuildDocxBlob(profile, blocks);
    const st = fmtBlocksStats(blocks);
    const name = fmtOutName(where, '.docx', opts.fileName);
    dlBlob(name, blob);
    fmtWorkspaceStatus('已生成 Word：' + st.paragraphs + ' 段 / ' + st.chars + ' 字（文字完整）');
    toast('Word 已生成：' + name, 'ok');
  } catch(err){
    const msg = (err && err.message) ? err.message : String(err);
    fmtWorkspaceStatus('生成 Word 失败：' + msg);
    toast('生成 Word 失败：' + msg, 'e');
  } finally {
    FMT_BUSY = false;
    fmtGenBtnState(false);
  }
}
async function fmtGeneratePdf(where, opts){
  opts = opts || {};
  if(FMT_BUSY){ toast('正在生成，请稍等…', 'w'); return; }
  const src = fmtSourceInfo(where);
  const text = (opts.text !== undefined && opts.text !== null) ? String(opts.text) : src.text;
  const blocks = text.trim() ? fmtParseMs(text) : [];
  if(!blocks.length){ toast('没有可导出的译文：请先完成翻译或校对', 'e'); return; }
  FMT_BUSY = true;
  fmtGenBtnState(true);
  fmtWorkspaceStatus('正在排版…');
  try {
    const profile = fmtGetTemplate() || fmtDefaultProfile();
    const res = await fmtRenderPdf(blocks, profile, function(i, n){
      fmtWorkspaceStatus('正在生成 PDF：第 ' + i + ' / ' + n + ' 页…');
    });
    const name = fmtOutName(where, '.pdf', opts.fileName);
    dlBlob(name, res.blob);
    fmtWorkspaceStatus('已生成 PDF：' + res.pages + ' 页 / ' + res.paragraphs + ' 段 / ' + res.chars + ' 字（文字完整）');
    toast('PDF 已生成：' + name, 'ok');
  } catch(err){
    const msg = (err && err.message) ? err.message : String(err);
    fmtWorkspaceStatus('生成 PDF 失败：' + msg);
    toast('生成 PDF 失败：' + msg, 'e');
  } finally {
    FMT_BUSY = false;
    fmtGenBtnState(false);
  }
}
function fmtOpenModal(where){
  FMT_MODAL_WHERE = where || 'work';
  const wh = FMT_MODAL_WHERE;
  const sections = fmtWorkspaceSections(wh);
  const checks = sections.map(function(s, i){
    return '<label style="display:flex;gap:8px;align-items:flex-start;padding:8px 10px;border-bottom:1px solid var(--bd);cursor:pointer;font-size:13px">' +
      '<input type="checkbox" class="copy-sec" data-i="' + i + '"' + (s.checked !== false ? ' checked' : '') + ' style="width:auto;margin-top:3px">' +
      '<span><b>' + esc(s.title) + '</b> <span style="color:var(--tx3);font-size:11px">（' + s.content.length + ' 字）</span>' +
      '<div style="font-size:11.5px;color:var(--tx3);margin-top:3px">' + esc(String(s.content).slice(0, 70).replace(/\s+/g, ' ')) + (s.content.length > 70 ? '…' : '') + '</div></span>' +
    '</label>';
  }).join('');
  const defStem = fmtDefaultStem(wh);
  const html =
    '<div class="alert i" style="margin-bottom:10px"><b>输出与文档</b>：先勾选要用的段落，再复制、导出 Markdown、生成 Word 或 PDF；文字只按勾选内容取用，不改写。</div>' +
    '<div style="font-size:13px;font-weight:600;margin-bottom:6px">1. 选择内容 <span id="out-picked-count" style="font-weight:400;color:var(--tx3);font-size:12px"></span></div>' +
    '<div style="display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap">' +
      '<button class="btn sm gray" id="copy-all">全选</button>' +
      '<button class="btn sm gray" id="copy-none">全不选</button>' +
      '<button class="btn sm gray" id="copy-core">' + (wh === 'work' ? '仅修订后译文' : '仅译文正文') + '</button>' +
    '</div>' +
    (checks ? '<div style="max-height:31vh;overflow:auto;border:1px solid var(--bd);border-radius:8px">' + checks + '</div>' : '<div class="alert w">当前没有可导出的内容，请先完成校对或翻译。</div>') +
    '<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center">' +
      '<label style="font-size:13px;color:var(--tx2)">文件名</label>' +
      '<input id="out-filename" type="text" value="' + esc(defStem) + '" placeholder="给文件起个名字（可不写扩展名）" style="flex:1;min-width:200px">' +
      '<span style="font-size:11.5px;color:var(--tx3)">自动加 .docx / .pdf / .md</span>' +
    '</div>' +
    (typeof citeBlockForDialog === 'function' ? '<div style="margin-top:8px">' + citeBlockForDialog() + '</div>' : '') +
    '<div style="margin-top:10px;font-size:13px;font-weight:600">2. 文档模板（可选）</div>' +
    '<div id="out-tplbox">' + fmtTplInfoHtml(fmtGetTemplate()) + '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px">' +
      '<input type="file" id="out-tpl-file" accept=".docx" style="max-width:250px">' +
      '<button class="btn gray sm" id="out-tpl-clear">清除模板</button>' +
    '</div>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">' +
      '<button class="btn pri" id="copy-do">📋 复制所选</button>' +
      '<button class="btn" id="out-md">📤 导出 Markdown</button>' +
      '<button class="btn pri" id="out-docx">📄 生成 Word (.docx)</button>' +
      '<button class="btn pri" id="out-pdf">📄 生成 PDF (.pdf)</button>' +
      '<button class="btn gray" id="copy-cancel">关闭</button>' +
    '</div>' +
    '<div id="fmt-status" style="margin-top:10px;font-size:12.5px;color:var(--tx2)"></div>' +
    '<div class="alert i" style="margin-top:10px;font-size:12px">模板只复制字体、字号、行距、段落缩进、页边距等格式；不会把样例里的文字和图片带进成稿。</div>';
  modal('📋 输出与文档（复制 / Word / PDF）', html);
  const box = function(i){ return document.querySelector('.copy-sec[data-i="' + i + '"]'); };
  const picked = function(){ return sections.filter(function(s, i){ const b = box(i); return b && b.checked; }); };
  const pickedText = function(){
    const p = picked();
    if(!p.length) return '';
    let text = p.map(function(s){ return s.content; }).join('\n\n');
    if(typeof citeBuildFromDialog === 'function'){
      try { const h = citeBuildFromDialog(); if(h) text = h + '\n\n' + text; } catch(e){}
    }
    return text;
  };
  const updateCount = function(){
    const n = picked().length;
    const el = document.querySelector('#out-picked-count');
    if(el) el.textContent = '已选 ' + n + ' / ' + sections.length + ' 段';
    const dis = !n;
    ['#copy-do', '#out-md', '#out-docx', '#out-pdf'].forEach(function(sel){
      const b = document.querySelector(sel);
      if(b) b.disabled = dis;
    });
  };
  document.querySelectorAll('.copy-sec').forEach(function(cb){ cb.onchange = updateCount; });
  updateCount();
  const fileName = function(){ const el = document.querySelector('#out-filename'); return el ? el.value : ''; };
  $('#copy-cancel').onclick = closeModal;
  $('#copy-all').onclick = function(){ sections.forEach(function(s, i){ box(i).checked = true; }); updateCount(); };
  $('#copy-none').onclick = function(){ sections.forEach(function(s, i){ box(i).checked = false; }); updateCount(); };
  $('#copy-core').onclick = function(){ sections.forEach(function(s, i){ box(i).checked = /修订后译文|终稿|定稿|译文正文/.test(s.title); }); updateCount(); };
  if(typeof citeBindDialog === 'function'){ citeBindDialog(); }
  $('#copy-do').onclick = async function(){
    const p = picked();
    if(!p.length){ toast('请至少勾选一段', 'w'); return; }
    const text = pickedText();
    try{
      await navigator.clipboard.writeText(text);
      closeModal();
      toast('已复制 ' + p.length + ' 段（' + text.length + ' 字）');
    }catch(e){ toast('复制失败，请手动选中文本', 'e'); }
  };
  $('#out-md').onclick = function(){
    const text = pickedText();
    if(!text){ toast('请至少勾选一段', 'w'); return; }
    const name = fmtOutName(wh, '.md', fileName());
    dl(name, text, 'text/markdown');
    fmtWorkspaceStatus('已导出 Markdown：' + name);
    toast('Markdown 已导出：' + name, 'ok');
  };
  $('#out-docx').onclick = function(){
    const text = pickedText();
    if(!text){ toast('请至少勾选一段', 'w'); return; }
    fmtGenerateDocx(wh, { text: text, fileName: fileName() });
  };
  $('#out-pdf').onclick = function(){
    const text = pickedText();
    if(!text){ toast('请至少勾选一段', 'w'); return; }
    fmtGeneratePdf(wh, { text: text, fileName: fileName() });
  };
  const fi = document.querySelector('#out-tpl-file');
  if(fi){
    fi.onchange = async function(){
      const f = this.files && this.files[0];
      if(!f) return;
      fmtWorkspaceStatus('正在识别样例格式…');
      try {
        const tpl = await fmtImportTemplateFile(f);
        const tb = document.querySelector('#out-tplbox');
        if(tb) tb.innerHTML = fmtTplInfoHtml(tpl);
        fmtRenderSettings();
        const first = (tpl.summary || '').split('\n')[0];
        fmtWorkspaceStatus('模板已导入：' + first);
        toast('样例格式已识别：' + first, 'ok');
      } catch(err){
        const msg = (err && err.message) ? err.message : String(err);
        fmtWorkspaceStatus('模板导入失败：' + msg);
        toast('模板导入失败：' + msg, 'e');
      }
      this.value = '';
    };
  }
  const tclr = document.querySelector('#out-tpl-clear');
  if(tclr){
    tclr.onclick = function(){
      fmtClearTemplate();
      const tb = document.querySelector('#out-tplbox');
      if(tb) tb.innerHTML = fmtTplInfoHtml(null);
      fmtRenderSettings();
      fmtWorkspaceStatus('已清除模板，将使用默认格式');
    };
  }
}
function fmtInit(){
  const fi = document.querySelector('#fmt-set-file');
  if(fi){
    fi.onchange = async function(){
      const f = this.files && this.files[0];
      if(!f) return;
      const info = document.querySelector('#fmt-set-info');
      if(info) info.textContent = '正在识别样例格式…';
      try {
        const tpl = await fmtImportTemplateFile(f);
        fmtRenderSettings();
        const first = (tpl.summary || '').split('\n')[0];
        toast('模板已导入：' + first, 'ok');
      } catch(err){
        fmtRenderSettings();
        toast('模板导入失败：' + (err && err.message ? err.message : err), 'e');
      }
      this.value = '';
    };
  }
  const clr = document.querySelector('#fmt-set-clear');
  if(clr){
    clr.onclick = function(){
      fmtClearTemplate();
      fmtRenderSettings();
      toast('已清除文档格式模板');
    };
  }
  const b1 = document.querySelector('#btn-docfmt');
  if(b1) b1.onclick = function(){ fmtOpenModal('work'); };
  const b2 = document.querySelector('#ts-btn-docfmt');
  if(b2) b2.onclick = function(){ fmtOpenModal('trans'); };
  const bc = document.querySelector('#btn-copy');
  if(bc) bc.onclick = function(){ if(!LAST_OUT){ toast('还没有结果可复制'); return; } fmtOpenModal('work'); };
  const bm = document.querySelector('#btn-md');
  if(bm) bm.onclick = function(){ if(!LAST_OUT){ toast('还没有结果可导出'); return; } fmtOpenModal('work'); };
  const tm = document.querySelector('#ts-btn-export-md');
  if(tm) tm.onclick = function(){ if(!TS_LAST_OUT){ toast('还没有译文', 'e'); return; } fmtOpenModal('trans'); };
  fmtRenderSettings();
}
window.FMTExport = {
  parseTemplateBuffer: fmtParseTemplateBuffer,
  importTemplateFile: fmtImportTemplateFile,
  getTemplate: fmtGetTemplate,
  clearTemplate: fmtClearTemplate,
  parseMs: fmtParseMs,
  blocksStats: fmtBlocksStats,
  buildDocxBlob: fmtBuildDocxBlob,
  buildDocumentXml: fmtBuildDocumentXml,
  layoutPages: fmtLayoutPages,
  renderPdf: fmtRenderPdf,
  buildPdfBlob: fmtBuildPdfBlob,
  sourceInfo: fmtSourceInfo,
  workspaceSections: fmtWorkspaceSections,
  outName: fmtOutName,
  openModal: fmtOpenModal,
  defaultProfile: fmtDefaultProfile
};
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fmtInit);
else fmtInit();
