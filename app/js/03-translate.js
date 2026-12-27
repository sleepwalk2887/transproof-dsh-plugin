/* ═══════════════════════════════════════════════════════════════
   v4.2 翻译工作台（Step 2）
   原文输入 → 选 Prompt → 个性化 → 调模型 → 送校对 / 文档导出 / 译注入库
   ═══════════════════════════════════════════════════════════════ */
const TS_FILES = { src: null }; // 翻译工作台专用（与校对工作台 __TP_FILES 隔离，避免相互覆盖）

function tsRenderPromptOptions(){
  const sel = $('#ts-prompt'); if(!sel) return;
  const cur = sel.value;
  sel.innerHTML = '<option value="">— 不使用 Prompt，用系统默认风格 —</option>' +
    PROMPTS.prompts
      .slice().sort((a,b) => (b.rating||0) - (a.rating||0))
      .map(p => {
        const tags = (p.styleTags || []).slice(0,3).join('·');
        return '<option value="' + p.id + '">' + esc(p.name) + (tags ? ' 〔' + tags + '〕' : '') + (p.rating ? ' ★' + Math.round(p.rating) : '') + '</option>';
      }).join('');
  sel.value = cur; // 保留上次选择
}
function tsRenderPromptMeta(){
  const id = $('#ts-prompt').value;
  const meta = $('#ts-promptMeta');
  if(!id){ meta.innerHTML = '<span style="color:var(--tx3)">使用系统默认翻译风格</span>'; return; }
  const p = PROMPTS.prompts.find(x => x.id === id);
  if(!p){ meta.textContent = ''; return; }
  const srcLabel = { 'from-original':'原文反推', 'from-translation':'真人文章', 'from-postscript':'译者后记', 'manual':'手写', 'from-terms':'术语库提炼' }[p.source] || p.source;
  meta.innerHTML = '<b>' + esc(p.name) + '</b> · 来源：' + esc(srcLabel) +
    (p.styleTags && p.styleTags.length ? ' · 标签：' + p.styleTags.slice(0,4).map(t => '<span class="g-tag">' + esc(t) + '</span>').join('') : '') +
    (p.rating ? ' · <span style="color:var(--ok)">★' + Math.round(p.rating) + '</span>' : '') +
    (p.core ? '<div style="margin-top:4px">' + esc(p.core.slice(0, 140)) + (p.core.length>140?'…':'') + '</div>' : '');
}

/* ── 上传原文（复用 P1 parseFile） ── */
function tsOnSrcFile(file){
  if(!file) return;
  const bar = $('#ts-srcFileBar');
  bar.style.display = 'flex';
  bar.innerHTML = '<span class="fb-spin"></span><span>正在解析 ' + esc(file.name) + '…</span>';
  bar.classList.add('has-file');
  parseFile(file, 'src', (msg, p) => {
    bar.innerHTML = '<span class="fb-spin"></span><span>' + esc(msg) + '</span><span class="fb-progress">' + Math.round(p*100) + '%</span>';
  }).then(async data => {
    if(data.kind === 'docx'){
      try{ data._zipBytes = await file.arrayBuffer(); }catch(_){}
    }
    TS_FILES.src = data;
    tsRenderSrcBar();
    $('#ts-src').value = data.fullText;
    $('#ts-srcStat').textContent = '已解析：' + data.chapters.length + ' 章节 / ' + data.fullText.length + ' 字';
    toast('已解析：' + data.chapters.length + ' 章节，' + data.fullText.length + ' 字');
    if(typeof fvPutFile === 'function') await fvPutFile('tsSrc', file);
    saveTask();
  }).catch(err => {
    bar.innerHTML = '';
    bar.classList.remove('has-file');
    toast('解析失败：' + errMsg(err), 'e');
  });
}
function tsRenderSrcBar(){
  const bar = $('#ts-srcFileBar');
  const f = TS_FILES.src;
  if(!f){ bar.style.display = 'none'; bar.innerHTML = ''; bar.classList.remove('has-file'); $('#ts-srcStat').textContent = '未输入'; $('#ts-srcChapterSel').innerHTML = ''; return; }
  bar.style.display = 'flex';
  bar.innerHTML = '<span class="fb-name">' + esc(f.fileName) + '</span><span class="fb-meta">' + kindLabel(f.kind) + ' · ' + f.chapters.length + ' 章节</span><button class="btn x" id="ts-srcX">✕</button>';
  bar.classList.add('has-file');
  $('#ts-srcX').onclick = () => { TS_FILES.src = null; tsRenderSrcBar(); $('#ts-src').value = ''; if(typeof fvDelFile === 'function') fvDelFile('tsSrc'); saveTask(); };
  // 章节下拉
  const sel = $('#ts-srcChapterSel');
  if(f.chapters.length > 1){
    sel.innerHTML = '<select id="ts-chapSel"><option value="-1">全部</option>' +
      f.chapters.map((c,i) => '<option value="' + i + '">' + esc((c.title||'').slice(0,30)) + '</option>').join('') + '</select>';
    $('#ts-chapSel').onchange = e => {
      const idx = +e.target.value;
      $('#ts-src').value = idx < 0 ? f.fullText : (f.chapters[idx]._srcText || f.chapters[idx].text);
    };
  }
  const _bb = $('#ts-btn-book'); if(_bb){ _bb.disabled = !(f.kind === 'epub' && f.chapters && f.chapters.length > 0); } const _bp = $('#ts-btn-proof'); if(_bp){ _bp.disabled = !(f.kind === 'epub' && f.chapters && f.chapters.length > 0 && f.chapters.some(x => x && (x.text||'').trim())); }
}

/* ── System prompt 构建 ── */
function buildTransSystem(proofMode){
  const L = [];
  const id = $('#ts-prompt').value;
  const p = id ? PROMPTS.prompts.find(x => x.id === id) : null;

  // 基础身份
  const lang = $('#ts-lang').value;
  L.push('你是一位专业的学术翻译家，正在把【' + (lang === 'auto' ? '外文' : lang) + '原文】译成【中文】。');
  L.push('');

  // 风格指令（Prompt 库 / 系统默认）
  if(p){
    L.push('【翻译风格指令 — 来自 Prompt 库「' + p.name + '」】');
    L.push(p.fullPrompt);
    L.push('');
  } else {
    if(proofMode){
      L.push('【本次是校对任务】译文通顺忠实、术语统一；校对阶段不做风格改写：不添加外文括注、不补写生卒年、不改变人名地名的写法、不新增译注。');
    } else {
      L.push('【默认风格】译文通顺忠实，符合中文表达习惯；术语首次出现附原文括注；不使用「值得注意的是」「综上所述」等机器腔填充语。');
    }
    L.push('');
  }
  if(proofMode){
    L.push('【校对模式提醒】以上翻译风格指令仅用于判断文风；校对不重译、不添加外文括注、不补生卒年、不改人名写法。');
    L.push('');
  }

  // 个性化
  const len = $('#ts-len').value;
  L.push('【句长偏好】' + ({ short:'短句（中文不超过 30 字）', medium:'中句（30-60 字为主）', long:'长句（60 字以上，保留复杂从句）' }[len] || ''));
  const mode = +$('#ts-mode').value;
  L.push('【直译/意译】1-5 档，当前 = ' + mode + '（1=逐字直译；3=平衡；5=自由意译）');
  L.push('');

  // 术语锁定
  const termMode = $('#ts-term').value;
  const _st = (typeof saneTerms === 'function') ? saneTerms() : TERMS;
  if(termMode !== 'off' && _st.length){
    const sample = _st.slice(0, 80).map(t => t.src + ' → ' + t.dst + (t.note ? '（' + t.note + '）' : '')).join(String.fromCharCode(10));
    L.push('【术语库锁定 — ' + (termMode === 'strict' ? '严格一致，不容手写变体' : '已确认术语严格一致') + '】');
    L.push(sample);
    L.push('');
  }
  if(GLOSS.terms.length && termMode !== 'off'){
    // M4（T-012）：走 approvedGloss() 唯一闸门（只认已批准词条）
    const _ag = (typeof approvedGloss === 'function') ? approvedGloss() : GLOSS.terms.filter(t => t.status === 'confirmed' && t.foreign && t.zh);
    const sample = _ag.filter(t => termActive(t)).slice(0, 60)
      .map(t => t.foreign + ' → ' + t.zh + (t.tags && t.tags.length ? ' [' + t.tags.join(',') + ']' : '')).join('\n');
    if(sample){
      L.push('【专有译词库 — confirmed 状态】');
      L.push(sample);
      L.push('');
    }
  }

  if(typeof glossConflictNotes === 'function'){
    const _gcn = glossConflictNotes();
    if(_gcn.length){
      L.push('【译词库冲突警告 — 必须核对原文，不得混用】');
      _gcn.forEach(x => L.push('· ' + x));
      L.push('');
    }
  }

  // 全局偏好
  if(PREFS){
    L.push('【全局风格偏好】');
    L.push(PREFS);
    L.push('');
  }

  // T-020：风格简报（翻译提示词同样带一份；校对模式不注入，避免诱导补外文括注）
  if(!proofMode && typeof toneBriefFor === 'function'){
    const _tb2 = toneBriefFor((($('#tone') || {}).value) || '专业可读');
    if(_tb2 && _tb2.length){
      L.push('【风格简报 · 体裁调性：' + ((($('#tone') || {}).value) || '专业可读') + '】');
      _tb2.forEach(x => L.push('· ' + x));
      L.push('');
    }
  }

  // 译注
  if(!proofMode && $('#ts-notes').value === 'on'){
    L.push('【译注要求】');
    L.push('翻译完成后，请在文末另起一段 `# 译注建议`，按下列格式逐条列出本次翻译过程产生的注释：');
    L.push('- 人名 → 中文译名（外文原文，生卒年）：类别=人物，备注=简要说明；建议入库=术语库');
    L.push('- 概念/术语 → 中文译名（外文原文）：类别=概念，备注=简要说明；建议入库=术语库');
    L.push('- 著作/篇名 → 中文译名（外文原文，年份）：类别=著作，备注=作者；建议入库=专有译词库');
    L.push('格式严格按上述模板，每条一行，便于程序解析入库。');
    L.push('');
  } else {
    L.push(proofMode ? '【本次为校对】不生成译注建议，也不要添加外文括注或补写人名原文。' : '【译注】本次无需生成译注建议。');
    L.push('');
  }

  if(proofMode){
    L.push('');
    L.push('【校对输出约束 — 覆盖上面的翻译产出格式】');
    L.push('本次只做校对，不重写全文：不要输出翻译任务的译文标题或译注段；不添加外文括注、生卒年或罗马字；不得凭印象改动原文没有写明的专名，不得编造外文拼写或生卒年。');
    L.push('批注必须只针对待校对译文里真实存在的错误，并逐字引用修改前的原译片段；同一问题只列一次。');
    L.push('');
    return L.join(String.fromCharCode(10));
  }

  // 文档模式段落对齐约束
  if(TS_FILES.src && TS_FILES.src.kind === 'docx' && TS_FILES.src._zipBytes){
    const paraCount = countBodyParagraphs(TS_FILES.src._zipBytes);
    L.push('【文档模式硬约束】译文将被程序逐段写回原文 Word 文档：');
    L.push('1.「# 译文」部分的段落数量、顺序必须与原文（' + paraCount + ' 个正文段落）完全一致，不得增删、合并或拆分；');
    L.push('2. 段落之间用一个空行分隔；');
    L.push('3. 段内如无必要不要使用 Markdown 记号（**、# 等），直接输出纯文本。');
    L.push('');
  }

  // 输出格式
  L.push('【输出格式 — 必须严格遵守，第一行就是标题本身，不得添加任何开场白】');
  L.push('输出的第一行必须是「# 译文」四个字符（井号+空格+译文两个字），不要加粗、不要变形、不要省略；');
  L.push('然后空一行开始译文正文，段落之间空一行。');
  L.push('');
  L.push('示例开头：');
  L.push('# 译文');
  L.push('');
  L.push('（译文正文，段落之间空一行）');
  if($('#ts-notes').value === 'on'){
    L.push('');
    L.push('译注段以「# 译注建议」另起一段开始，逐条列出，每条一行。');
  }
  L.push('');
  L.push('禁止输出「好的，以下是译文」「翻译如下」等任何客套开场白——直接以「# 译文」开头。');

  return L.join('\n');
}

// 解析 docx 计算正文段落数（不依赖 dom 但要 JSZip）
async function countBodyParagraphs(zipBytes){
  try{
    await loadLib('JSZip', ['https://registry.npmmirror.com/jszip/3.10.1/files/dist/jszip.min.js', 'https://cdn.bootcdn.net/ajax/libs/jszip/3.10.1/jszip.min.js', 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', 'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js']);
    const zip = await window.JSZip.loadAsync(zipBytes);
    const xml = await zip.file('word/document.xml').async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const body = doc.getElementsByTagName('w:body')[0];
    if(!body) return 0;
    let n = 0;
    for(const p of Array.from(body.children)) if(p.tagName === 'w:p'){
      const t = p.getElementsByTagName('w:t');
      const text = Array.from(t).map(x => x.textContent).join('').trim();
      if(text) n++;
    }
    return n;
  }catch(_){ return 0; }
}

/* ── 提取译文段（v4.59：逐行清扫，剔除所有「译文」标题与所有「译注」段；多章全文不再截断）── */
function __trIsNoteHead(tr){
  return /^#{1,4}\s*译\s*注/.test(tr) || /^\*\*[^*]{0,24}译\s*注[^*]*\*\*/.test(tr) || /^【译注/.test(tr) || /^⚠️\s*疑难/.test(tr);
}
function __trIsTitleHead(tr){
  return /^#{1,4}\s*译\s*文\s*(?:[:：].*)?$/.test(tr) || /^\*\*\s*译\s*文\s*\*\*\s*(?:[:：].*)?$/.test(tr) || /^【译\s*文】\s*$/.test(tr);
}
function __trIsOtherHead(tr){
  return /^#{1,4}\s/.test(tr) || /^\*\*[^*]{1,20}\*\*\s*$/.test(tr) || /^【[^】]{1,12}】\s*$/.test(tr);
}
function extractTransText(mdText){
  const t = String(mdText || '').replace(/\r\n/g, String.fromCharCode(10)).trim();
  if(!t) return null;
  const lines = t.split(String.fromCharCode(10));
  const out = [];
  let inNote = false;
  for(let i = 0; i < lines.length; i++){
    const ln = lines[i];
    const tr = ln.trim();
    if(__trIsNoteHead(tr)){ inNote = true; continue; }
    if(__trIsTitleHead(tr)){ inNote = false; continue; }
    if(inNote){ if(__trIsOtherHead(tr)) inNote = false; else continue; }
    out.push(ln);
  }
  let body = out.join(String.fromCharCode(10));
  body = body.replace(/^(?:好的|以下是|翻译如下|译文如下)[^\n]*[:：]?\s*\n/, '');
  body = body.trim();
  return body || null;
}
function extractTransNotes(mdText){
  const t = String(mdText || '').replace(/\r\n/g, String.fromCharCode(10));
  if(!t) return null;
  const lines = t.split(String.fromCharCode(10));
  const arr = [];
  let inNote = false;
  for(let i = 0; i < lines.length; i++){
    const tr = lines[i].trim();
    if(__trIsNoteHead(tr)){ inNote = true; continue; }
    if(!inNote) continue;
    if(!tr) continue;
    if(__trIsTitleHead(tr)){ inNote = false; continue; }
    if(__trIsOtherHead(tr)){ inNote = false; continue; }
    const s = tr.replace(/^[-*·]\s*/, '').replace(/^\d+[.、]\s*/, '').trim();
    if(s && s !== '无' && s !== '- 无') arr.push(s);
  }
  return arr.length ? arr : null;
}
function collectAllTransNotes(){
  const out = [];
  const seen = {};
  const add = (line) => { const s = String(line || '').trim(); if(!s || seen[s]) return; seen[s] = 1; out.push(s); };
  let fromOut = null;
  try { fromOut = (typeof TS_LAST_OUT !== 'undefined') ? extractTransNotes(TS_LAST_OUT) : null; } catch(e){ fromOut = null; }
  (fromOut || []).forEach(add);
  try {
    if(typeof TS_FILES !== 'undefined' && TS_FILES.src && TS_FILES.src.chapters){
      TS_FILES.src.chapters.forEach(c => { if(c && c._notes && c._notes.length) c._notes.forEach(add); });
    }
  } catch(e){}
  return out;
}

/* ── 跑翻译 ── */
let TS_ABORT = null;
let TS_RUNNING = false;
async function tsRun(){
  if(TS_RUNNING){ toast('翻译正在进行中，请勿重复点击', 'w'); return; }
  const src = $('#ts-src').value.trim();
  if(!src){ toast('请先输入或上传原文', 'e'); return; }
  TS_RUNNING = true;
  $('#ts-btn-run').disabled = true;
  $('#ts-btn-stop').disabled = false;
  $('#ts-actions').hidden = false;
  $('#ts-actions').style.display = 'flex';
  $('#ts-btn-docout').disabled = true;
  $('#ts-out').innerHTML = '';
  $('#ts-outHint').textContent = '运行中…';
  $('#ts-runStat').textContent = '⏳';
  const t0 = Date.now();
  const sys = buildTransSystem();
  const MAX_IN_CHARS = CFG.maxInChars || 80000; // 原文截断上限（可在设置页调整）
  const user = '【外文原文】\n' + src.slice(0, MAX_IN_CHARS);
  if(src.length > MAX_IN_CHARS){
    toast('原文 ' + src.length + ' 字超过 ' + MAX_IN_CHARS + ' 字上限，已截断到上限。建议：切章节翻译，或启用更智能的分块模式', 'w');
  }
  try{
    const tsTotal = Math.round(countChars(src) * 1.3);
    showProgress('ts-');
    updateProgress(0, tsTotal, 'ts-');
    const tsRender = makeStreamRenderer($('#ts-out'));
    const { text, usage } = await callModel(sys, user, (d, full) => {
      tsRender(full);
      updateProgress(full.length, tsTotal, 'ts-');
    }, 'trans', draftOv());
    hideProgress('ts-');
    TS_LAST_OUT = text;
    try{
      if(TS_FILES.src && TS_FILES.src.chapters){
        var _chs = TS_FILES.src.chapters;
        var _idx = -1;
        for(var _i = 0; _i < _chs.length; _i++){ if(_chs[_i] && (_chs[_i]._srcText || _chs[_i].text) === src){ _idx = _i; break; } }
        if(_idx >= 0){ _chs[_idx]._translated = true; _chs[_idx]._transText = text; }
      }
    }catch(e){}
    $('#ts-out').style.whiteSpace = '';
    $('#ts-out').innerHTML = md(text);
    $('#ts-s-time').textContent = ((Date.now()-t0)/1000).toFixed(1) + ' 秒';
    $('#ts-s-src').textContent = fmt(countChars(src));
    $('#ts-s-out').textContent = fmt(countChars(text));
    $('#ts-s-tok').textContent = usage ? (fmt((usage.prompt_tokens||0)+(usage.completion_tokens||0)) + ' tokens') : '（未返回）';
    $('#ts-stats').style.display = 'flex';
    $('#ts-outHint').textContent = '完成 · ' + new Date().toLocaleTimeString('zh-CN');
    $('#ts-runStat').textContent = '✓';
    saveTask();
    // T-022 专名收集：译完自动抽专名 + 建议译名入词库（勾选了翻译页「翻译后抽专名」才做）
    if($('#ts-c-noun') && $('#ts-c-noun').checked && typeof tsCollectNouns === 'function') tsCollectNouns(src).catch(() => {});
    if($('#ts-c-term') && $('#ts-c-term').checked && typeof tsCollectTerms === 'function') tsCollectTerms(src).catch(() => {});
    // 文档模式按钮：仅当原文是 docx 时启用
    if(TS_FILES.src && TS_FILES.src.kind === 'docx' && TS_FILES.src._zipBytes){
      $('#ts-btn-docout').disabled = false;
    }
    // Prompt 评分提示（轻量）
    const id = $('#ts-prompt').value;
    if(id){
      const p = PROMPTS.prompts.find(x => x.id === id);
      if(p){
        p.useCount = (p.useCount || 0) + 1;
        savePrompts();
      }
    }
  }catch(err){
    hideProgress('ts-');
    $('#ts-outHint').textContent = '失败';
    $('#ts-runStat').textContent = '✗';
    $('#ts-out').innerHTML = '<div class="alert e">' + esc(err.message) + '</div>';
  }finally{
    TS_RUNNING = false;
    $('#ts-btn-run').disabled = false;
    $('#ts-btn-stop').disabled = true;
  }
}
let TS_LAST_OUT = '';

$('#ts-btn-run').onclick = tsRun;
$('#ts-btn-stop').onclick = () => { if(TS_ABORT) TS_ABORT.abort(); toast('已中断'); };
$('#ts-btn-collections').onclick = () => openCollectionPicker();
$('#ts-srcUpload').onclick = () => $('#ts-srcFile').click();
$('#ts-srcFile').onchange = e => { tsOnSrcFile(e.target.files[0]); e.target.value = ''; };
$('#ts-srcClear').onclick = () => { TS_FILES.src = null; tsRenderSrcBar(); $('#ts-src').value = ''; if(typeof fvDelFile === 'function') fvDelFile('tsSrc'); saveTask(); };
$('#ts-prompt').onchange = tsRenderPromptMeta;
// 初始化 Prompt 下拉
setTimeout(tsRenderPromptOptions, 150);

/* ── 一键送校对 ── */
$('#ts-btn-sendproof').onclick = () => {
  const txt = extractTransText(TS_LAST_OUT);
  if(!txt){ toast('译文里找不到译文段，请确认模型输出格式', 'e'); return; }
  $('#dst').value = txt;
  // 原文完整转交：文本直接填入；文件（含 docx）整体挂到校对页文件槽，保留章节选择能力
  if(TS_FILES.src){
    $('#src').value = TS_FILES.src.fullText || '';
    __TP_FILES.src = TS_FILES.src;
    renderFileBar('src');
  }
  // 切到校对工作台
  document.querySelector('button[data-page="p-work"]').click();
  toast('已送校对：原文 + 译文都已就位，可点「开始校对」', 'ok');
};

/* ── 文档模式导出（翻译→原文 docx） ── */
async function tsExportTransDocx(){
  if(TS_FILES.src && TS_FILES.src.kind === 'epub' && TS_FILES.src._epub && typeof buildEpubFromChapters === 'function'){
    try{
      const blob = await buildEpubFromChapters(TS_FILES.src._epub, TS_FILES.src.chapters);
      const base = (TS_FILES.src.fileName || '译文').replace(/\.[^.]+$/, '');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = base + '_译文.epub'; a.click();
      setTimeout(function(){ URL.revokeObjectURL(a.href); }, 3000);
      toast('已导出 EPUB 译文（保留图片与版式）');
    }catch(e){ toast('导出失败：' + e.message, 'e'); }
    return;
  }
  if(!TS_FILES.src || TS_FILES.src.kind !== 'docx' || !TS_FILES.src._zipBytes){
    toast('请先上传原文 docx 文件', 'e'); return;
  }
  const proofText = extractTransText(TS_LAST_OUT);
  if(!proofText){ toast('译文里找不到「# 译文」段', 'e'); return; }
  try{
    await loadLib('JSZip', ['https://registry.npmmirror.com/jszip/3.10.1/files/dist/jszip.min.js', 'https://cdn.bootcdn.net/ajax/libs/jszip/3.10.1/jszip.min.js', 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js', 'https://unpkg.com/jszip@3.10.1/dist/jszip.min.js']);
    const zip = await window.JSZip.loadAsync(TS_FILES.src._zipBytes);
    const xml = await zip.file('word/document.xml').async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const body = doc.getElementsByTagName('w:body')[0];
    const paras = [];
    for(const p of Array.from(body.children)){
      if(p.tagName === 'w:p'){
        const ts = Array.from(p.getElementsByTagName('w:t'));
        const text = ts.map(t => t.textContent).join('').trim();
        if(text) paras.push({ p, ts, text });
      }
    }
    const segs = proofText.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
    const n = Math.min(paras.length, segs.length);
    let replaced = 0;
    for(let i = 0; i < n; i++){
      const target = paras[i], newText = segs[i];
      if(newText === target.text) continue;
      let first = true;
      for(const t of target.ts){
        if(first){ t.textContent = newText; t.setAttribute('xml:space','preserve'); first = false; }
        else t.textContent = '';
      }
      replaced++;
    }
    let serialized = new XMLSerializer().serializeToString(doc);
    serialized = serialized.replace(/^\s*<\?xml[^>]*\?>\s*/i, '');
    const newXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' + serialized;
    zip.file('word/document.xml', newXml);
    const blob = await zip.generateAsync({ type:'blob', mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    const baseName = (TS_FILES.src.fileName || '原文.docx').replace(/\.docx$/i, '');
    dlBlob('翻译后_' + baseName + '.docx', blob);
    toast('已生成：替换 ' + replaced + ' 段' + (paras.length !== segs.length ? '（⚠ 段数不匹配，余段保留原文）' : ''), 'ok');
  }catch(err){
    toast('导出失败：' + err.message, 'e');
  }
}
$('#ts-btn-docout').onclick = tsExportTransDocx;

/* ── 导出 Markdown ── */
$('#ts-btn-export-md').onclick = () => {
  if(!TS_LAST_OUT){ toast('还没有译文', 'e'); return; }
  dl('译文_' + today() + '.md', TS_LAST_OUT, 'text/markdown');
};

/* ── 译注建议入库（v4.59：修字段颠倒 + 全章收集 + 去重）── */
function tsParseNoteLine(line){
  const hasCJK = s => /[\u4e00-\u9fff]/.test(s || '');
  const stripLead = s => String(s || '').trim().replace(/^[-*·]\s*/, '').replace(/^\d+[.、]\s*/, '').trim();
  const s = stripLead(line);
  if(!s) return null;
  let left = '', right = s;
  const ai = s.indexOf('→');
  const ai2 = (ai < 0) ? s.indexOf('->') : -1;
  const cut = (ai >= 0) ? ai : ai2;
  if(cut >= 0){ left = s.slice(0, cut).trim(); right = s.slice(cut + (ai >= 0 ? 1 : 2)).trim(); }
  let namePart = right, meta = '';
  const ci = right.search(/[：:]/);
  if(ci > 0){ namePart = right.slice(0, ci).trim(); meta = right.slice(ci + 1).trim(); }
  let zh = namePart, paren = '';
  const pi = namePart.search(/[（(]/);
  if(pi > 0){ zh = namePart.slice(0, pi).trim(); paren = namePart.slice(pi + 1).replace(/[)）]\s*$/, '').trim(); }
  let foreign = '';
  if(paren) foreign = paren.split(/[，,；;]/)[0].trim();
  if(!foreign && left && /[A-Za-z]/.test(left)) foreign = left;
  if(!hasCJK(zh) && hasCJK(left)){ const t = zh; zh = left; if(!foreign || !/[A-Za-z]/.test(foreign)) foreign = t; }
  if(hasCJK(foreign) && !hasCJK(zh) && /[A-Za-z]/.test(zh)){ const t2 = zh; zh = foreign; foreign = t2; }
  const pick = k => { const m = new RegExp(k + '\\s*[=＝]\\s*([^，,；;]+)').exec(meta); return m ? m[1].trim() : ''; };
  const cat = pick('类别');
  const note = pick('备注');
  const dm = /建议入库\s*[=＝]\s*([^；;，,\s]+)/.exec(meta);
  const dest = dm ? dm[1].trim() : '';
  return { raw: line, zh: zh, foreign: foreign, cat: cat, note: note, dest: dest };
}
function tsImportNotes(parsed, dest){
  let added = 0, skipped = 0;
  (parsed || []).forEach(p => {
    if(!p || !p.zh || !p.foreign){ skipped++; return; }
    const hasCJK = s => /[\u4e00-\u9fff]/.test(s || '');
    if(!hasCJK(p.zh)){ skipped++; return; }
    const cat = ['人物','概念','著作','学派','机构','事件','其他'].indexOf(p.cat) >= 0 ? p.cat : ((typeof guessCat === 'function' ? guessCat(p.foreign, p.note || p.cat || '') : '') || '其他');
    if(dest === 'terms'){
      const k = p.foreign.toLowerCase();
      const ex = TERMS.find(x => x && x.src && String(x.src).trim().toLowerCase() === k);
      if(ex){ skipped++; return; }
      if(typeof termIsSane === 'function' && !termIsSane({ src: p.foreign, dst: p.zh })){ skipped++; return; }
      TERMS.push({ src: p.foreign, dst: p.zh, cat: cat, note: p.note || '' });
      added++;
    } else {
      const fk = (typeof fKey === 'function') ? fKey(p.foreign) : String(p.foreign).toLowerCase();
      const ex = GLOSS.terms.find(t => t && t.foreign && ((typeof fKey === 'function' ? fKey(t.foreign) : String(t.foreign).toLowerCase()) === fk));
      if(ex){ skipped++; return; }
      GLOSS.terms.push({ zh: p.zh, foreign: p.foreign, aliases: [], type: cat || '概念', tags: ['译注建议'], status: 'pending', recommend: 'rec', note: p.note || '', sources: [], occurrences: [], id: GID++, url: '', created: Date.now(), updated: Date.now() });
      added++;
    }
  });
  return { added: added, skipped: skipped };
}
function tsShowNotesImport(){
  const notes = collectAllTransNotes();
  if(!notes.length){ toast('译文里没有「译注建议」段，或本轮关了译注生成', 'e'); return; }
  const parsed = notes.map(tsParseNoteLine).filter(p => p && (p.zh || p.foreign));
  if(!parsed.length){ toast('没有解析到可入库的译注条目', 'e'); return; }
  modal('译注建议入库（' + parsed.length + ' 条）— 勾选要入库的，再选目的地', [
    '<div style="max-height:340px;overflow:auto;border:1px solid var(--bd);border-radius:8px">',
    parsed.map((p, i) => '<label style="display:flex;gap:8px;padding:6px 10px;border-bottom:1px solid var(--bd)">' +
      '<input type="checkbox" data-ni="' + i + '" checked style="width:auto">' +
      '<div style="flex:1;font-size:12.5px"><b>' + esc(p.zh) + '</b>' + (p.foreign ? ' <span style="color:var(--tx3)">（' + esc(p.foreign) + '）</span>' : '') +
      (p.cat || p.note ? '<div style="color:var(--tx3);font-size:11.5px">' + esc([p.cat ? ('类别：' + p.cat) : '', p.note ? ('备注：' + p.note) : '', p.dest ? ('建议入库：' + p.dest) : ''].filter(Boolean).join(' · ')) + '</div>' : '') + '</div></label>').join(''),
    '</div>',
    '<div style="display:flex;gap:8px;margin-top:12px;align-items:center">' +
      '<label><input type="radio" name="ts-impdest" value="terms" checked style="width:auto"> 入术语库（src/dst 形式）</label>' +
      '<label><input type="radio" name="ts-impdest" value="gloss" style="width:auto"> 入专有译词库（zh/foreign 形式）</label>' +
      '<span style="flex:1"></span>' +
      '<button class="btn pri" id="ts-notes-ok">✓ 入库</button>' +
      '<button class="btn gray sm" id="ts-notes-cancel">取消</button>' +
    '</div>'
  ].join(''));
  $('#ts-notes-cancel').onclick = closeModal;
  $('#ts-notes-ok').onclick = () => {
    const dest = document.querySelector('input[name="ts-impdest"]:checked').value;
    const picks = Array.from(document.querySelectorAll('[data-ni]:checked')).map(c => parsed[+c.dataset.ni]);
    const rr = tsImportNotes(picks, dest);
    save(LS.terms, TERMS); renderTerms();
    saveGloss(); renderGloss();
    closeModal();
    toast('✓ 已入' + (dest==='terms'?'术语库':'专有译词库') + '：新增 ' + rr.added + ' 条' + (rr.skipped ? '，跳过 ' + rr.skipped + ' 条重复/不完整' : ''));
  };
}
$('#ts-btn-notes').onclick = tsShowNotesImport;
window.extractTransText = extractTransText;
window.extractTransNotes = extractTransNotes;
window.collectAllTransNotes = collectAllTransNotes;
window.tsParseNoteLine = tsParseNoteLine;
window.tsImportNotes = tsImportNotes;
window.tsShowNotesImport = tsShowNotesImport;
