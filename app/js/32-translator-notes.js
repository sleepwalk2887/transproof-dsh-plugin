/* ═══════════════════════════════════════════════════════════════
   v4.65.0 译者注 · 术语卡片（校对完成后直接出现在结果框中）
   - 从校对输出（「术语与争议点」「术语总览」「注释建议」）解析词条
   - 合并本地已批准专有译词库 + 术语库中出现在原文里的词条
   - 统一成四项：名称 / 原文 / 是什么 / 中文语境（与「是什么」重复或译名即原文时省略）
   - 每条可选择、单独复制或全部复制，零额外模型调用
   ═══════════════════════════════════════════════════════════════ */
(function(){
  var LS_TN = 'tp.tnotes';
  var MAX_ITEMS = 12;
  var lastItems = [];

  function _clean(s){
    return String(s || '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^[\s·•\-*>]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function _clip(s, n){ s = _clean(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function _normKey(s){ return _clean(s).toLowerCase().replace(/[\s「」『』“”"'《》【】（）()：:，,；;。.·\-—]/g, ''); }
  /* 中文语境与「是什么」或名称说的是同一件事时，按用户要求省略 */
  function _zhText(it){
    var zh = (it && it.zh ? it.zh : '').trim();
    if(!zh) return '';
    var nz = _normKey(zh);
    if(nz === _normKey(it.what) || nz === _normKey(it.name) || nz === _normKey(it.orig)) return '';
    // 「在本语境中译为「X」」而无额外解释时，与名称本身等价，省略
    var core = zh.replace(/^在本语境中译为\s*[「『“"]?[^」』”"]+[」』”"]?[：:]?/, '').trim();
    if(!core) return '';
    if(_normKey(core) === _normKey(it.what) || _normKey(core) === _normKey(it.name) || _normKey(core) === _normKey(it.orig)) return '';
    return zh;
  }
  function _hasCJK(s){ return /[\u3400-\u9fff]/.test(s || ''); }

  function _sections(md){
    var lines = String(md || '').replace(/\r/g, '').split('\n');
    var out = [], cur = null;
    for(var i = 0; i < lines.length; i++){
      var m = /^\s*#{2,4}\s*(.+?)\s*$/.exec(lines[i]);
      if(m){
        cur = { title: _clean(m[1]), lines: [] };
        out.push(cur);
      } else if(cur){
        cur.lines.push(lines[i]);
      }
    }
    return out;
  }
  function _splitRow(line){
    var s = line.trim();
    if(!s) return null;
    if(s.charAt(0) !== '|') return null;
    if(/^\|?\s*:?-{2,}/.test(s)) return null;
    var cells = s.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(function(x){ return _clean(x); });
    return cells;
  }
  function _pickName(text, cands){
    if(!text && !(cands && cands.length)) return '';
    var s = _clean(text || '');
    // 1) 引号里的译名最可靠：译为「表征」 / 推荐「X」
    var q = /[「『“"《]([^」』”"》]{1,40})[」』”"》]/.exec(s);
    if(q && _hasCJK(q[1])) return q[1].trim();
    // 2) 去掉常见前缀
    s = s.replace(/^(?:明确)?(?:(?:本语境)?推荐(?:一个)?(?:译法|译名|译为)?|建议(?:译名|译为|译作)?|可?译为|可?译作|采用|使用)\s*[:：]?\s*/, '');
    // 3) 取第一个短句（排除「理由/结合/该词」等说明性起头）
    var seg = s.split(/[，,；;。:：（(—\-]/)[0].trim();
    if(seg && _hasCJK(seg) && seg.length <= 24 && !/^(?:明确|推荐|一个|译法|理由|结合|该词|此译|最贴切|在本|根据)/.test(seg)) return seg;
    // 4) 从通行译法候选里取第一个
    if(cands && cands.length) return cands[0];
    return '';
  }

  /* 把一个词条块（### 词条：X / · 词条：X / **词条：X** 后的正文）解析成卡片 */
  function _pushTermBlock(origRaw, bodyLines, items, seen, headText){
    var orig = _clean(origRaw || '').split(/\s*[+＋]\s*/)[0].split(/[（(：:，,；;]/)[0].replace(/^[「『“"]|[」』”"]$/g, '').trim();
    if(!orig || orig.length > 80) return;
    var full = (bodyLines || []).join('\n').replace(/\*\*/g, '').replace(/`/g, '');
    function grab(re){ var m = re.exec(full); return m ? _clean(m[1]) : ''; }
    function grabRaw(re){ var m = re.exec(full); return m ? String(m[1] || '').replace(/\r/g, '').trim() : ''; }
    var etym = grab(/(?:字面\s*[\/／]\s*词源|词源\s*[\/／]\s*字面义|字面义|词源)\s*[:：]\s*([^\n]+)/);
    var optRaw = grabRaw(/通行译法\s*[:：]?\s*([\s\S]*?)(?=\n\s*(?:本语境推荐|理由|代价说明|建议处理|辨析)\s*[:：]?|\n\s*#{1,4}\s|$)/);
    var cands = [];
    if(optRaw){
      String(optRaw).split('\n').forEach(function(ln){
        var m = /^\s*[-*·•]\s+(.+)/.exec(ln);
        if(!m) return;
        var c = _clean(m[1]).split(/[（(:：;；\/]/)[0].trim();
        if(c && c.length <= 24 && _hasCJK(c) && !/^(译法|其一|其二)/.test(c)) cands.push(c);
      });
    }
    var analysis = grab(/辨析\s*[:：]\s*([^\n]+)/);
    var recommend = grab(/本语境推荐\s*[:：]\s*([^\n]+)/).split(/理由\s*[:：]/)[0].trim();
    var reason = grab(/理由\s*[:：]\s*([^\n]+)/);
    var cost = grab(/代价说明\s*[:：]\s*([^\n]+)/);
    var sug = grab(/(?:建议译名|推荐译名|中文译名|译名)\s*[:：]\s*([^\n]+)/);
    var name = _pickName(recommend, cands) || _pickName(sug, cands) || _pickName(headText, cands) || '';
    if(!name) return;
    if(name === orig && !_hasCJK(name)) return;
    var parts = [];
    if(etym) parts.push('字面／词源：' + etym);
    if(cands.length) parts.push('通行译法：' + cands.join('、'));
    else if(optRaw) parts.push('通行译法：' + optRaw.replace(/\s+/g, ' ').slice(0, 120));
    if(analysis) parts.push('辨析：' + analysis);
    if(cost) parts.push('代价说明：' + cost);
    var what = _clip(parts.join('；') || ('术语／专名，原文为「' + orig + '」，本段译作「' + name + '」。'), 280);
    // 「中文语境」：本语境里它被译成什么、为什么这样译；与「是什么」重复或译名即原文时省略
    var zh = '';
    if(recommend){
      var extra = recommend;
      // 去掉重复的「推荐译为 name」这类壳，保留解释
      extra = extra.replace(/^(?:明确)?(?:本语境)?推荐(?:一个)?(?:译法|译名|译为|译作)?\s*[:：]?\s*/, '').replace(/^(?:可)?(?:译为|译作|用|取|选)\s*[「『“"]?[^」』”"，,。;；：:\s]{1,24}[」』”"]?\s*/, '').replace(/^[。；;，,\s]+/, '');
      if(extra && _normKey(extra) === _normKey(name)) extra = '';
      zh = '在本语境中译为「' + name + '」' + (extra ? '：' + extra : '') + (reason ? '（理由：' + reason + '）' : '');
    }
    if(zh && (_normKey(zh) === _normKey(what) || _normKey(zh) === _normKey(orig) || _normKey(zh) === _normKey(name))) zh = '';
    var key = _normKey(orig) + '|' + _normKey(name);
    if(seen[key]) return;
    seen[key] = 1;
    items.push({ name: _clip(name, 60), orig: _clip(orig, 80), what: what, zh: _clip(zh, 240) });
  }

  function _parseTermSection(sec, items, seen){
    var lines = sec.lines;
    // 1) markdown 表格：原文词 | 建议译名 | ...
    for(var i = 0; i < lines.length; i++){
      var cells = _splitRow(lines[i]);
      if(!cells || cells.length < 2) continue;
      var a = cells[0], b = cells[1];
      if(!a || !b) continue;
      if(/^(原文词?|术语|词条|原文|序号|名称)$/.test(a)) continue; // 表头
      if(/^(建议译名|中文|译名|中文译名)$/.test(b)) continue;
      if(/^[-—\s]+$/.test(a) || /^[-—\s]+$/.test(b)) continue;
      var orig = _clip(a, 80), name = _clip(b, 60);
      if(!orig || !name) continue;
      if(!_normKey(orig) || !_normKey(name)) continue;
      var key = _normKey(orig) + '|' + _normKey(name);
      if(seen[key]) continue;
      seen[key] = 1;
      var extra = cells.slice(2).filter(Boolean).join('；');
      items.push({ name: name, orig: orig, what: _clip(extra || ('术语/专名，原文为「' + orig + '」，本段译作「' + name + '」。'), 260), zh: '' });
    }
    // 2) 词条块：· 词条：xxx / 词源 / 现有译法 / 辨析 / 本语境推荐
    var blocks = [], cur = null;
    for(var j = 0; j < lines.length; j++){
      var ln = lines[j];
      var c = /^\s*(?:[·•\-*]\s*)?(?:\*\*)?词条(?:\*\*)?\s*[:：]\s*(.+)$/.exec(ln);
      var h = /^\s*(?:[·•\-*]|\d+[.、])\s*\*\*([^*：:]{2,48})\*\*\s*[:：]?\s*(.*)$/.exec(ln);
      if(c || h){
        if(cur) blocks.push(cur);
        cur = { head: c ? c[1] : h[1], body: c ? '' : (h[2] || ''), lines: [] };
      } else if(cur){
        cur.lines.push(ln);
      }
    }
    if(cur) blocks.push(cur);
    blocks.forEach(function(b){
      if(_splitRow(b.head)) return; // 表格行不重复处理
      _pushTermBlock(b.head, b.lines, items, seen, b.body || b.head);
    });
  }

  function _parseTermHeading(title, lines, items, seen){
    var m = /^词条\s*[:：]\s*(.+)$/.exec(title);
    if(!m) return;
    _pushTermBlock(m[1], lines, items, seen, m[1]);
  }

  function _parseNoteSection(sec, items, seen){
    var txt = sec.lines.join('\n');
    var re = /[「『“"]([^」』”"]{1,60})[」』”"]\s*(?:译为|译作|可译为)\s*[「『“"]([^」』”"]{1,40})[」』”"]\s*[，,：:]?\s*([^\n①-⑩]{0,200})/g;
    var m;
    while((m = re.exec(txt))){
      var orig = _clean(m[1]), name = _clean(m[2]), why = _clean(m[3]);
      if(!orig || !name) continue;
      var key = _normKey(orig) + '|' + _normKey(name);
      if(seen[key]) continue;
      seen[key] = 1;
      items.push({ name: _clip(name, 60), orig: _clip(orig, 80), what: _clip('原文「' + orig + '」在本文中译作「' + name + '」' + (why ? '，' + why : '。'), 240), zh: '' });
    }
  }

  function _libraryItems(src, proof, items, seen){
    var srcLow = String(src || '').toLowerCase();
    // 专有译词库：优先已批准
    try{
      var gl = (typeof GLOSS !== 'undefined' && GLOSS && Array.isArray(GLOSS.terms)) ? GLOSS.terms : [];
      var confirmed = gl.filter(function(t){ return t && t.status === 'confirmed' && t.foreign && t.zh; });
      confirmed.concat(gl.filter(function(t){ return t && t.status !== 'confirmed' && t.foreign && t.zh; }));
      var list = confirmed.slice(0, 40);
      for(var i = 0; i < list.length; i++){
        var t = list[i];
        var f = String(t.foreign || '').trim();
        if(!f || srcLow.indexOf(f.toLowerCase()) < 0) continue;
        var name = _clean(t.zh), orig = _clean(f);
        var key = _normKey(orig) + '|' + _normKey(name);
        if(seen[key]) continue;
        seen[key] = 1;
        var note = _clean(t.note || '');
        var type = _clean(t.type || '');
        var what = (type ? type + '：' : '') + (note || ('专有译名／术语，原文为「' + orig + '」，在本段译作「' + name + '」。'));
        items.push({ name: _clip(name, 60), orig: _clip(orig, 80), what: _clip(what, 260), zh: '' });
        if(items.length >= MAX_ITEMS) return;
      }
    }catch(e){}
    // 术语库
    try{
      var terms = (typeof TERMS !== 'undefined' && Array.isArray(TERMS)) ? TERMS : [];
      for(var j = 0; j < terms.length && items.length < MAX_ITEMS; j++){
        var tm = terms[j]; if(!tm || !tm.src || !tm.dst) continue;
        var s = String(tm.src).trim();
        if(!s || srcLow.indexOf(s.toLowerCase()) < 0) continue;
        var name2 = _clean(tm.dst), orig2 = _clean(s);
        var key2 = _normKey(orig2) + '|' + _normKey(name2);
        if(seen[key2]) continue;
        seen[key2] = 1;
        var nt = _clean(tm.note || ''), ct = _clean(tm.cat || '');
        var what2 = (ct ? ct + '：' : '') + (nt || ('术语，原文「' + orig2 + '」在本段统一译为「' + name2 + '」。'));
        items.push({ name: _clip(name2, 60), orig: _clip(orig2, 80), what: _clip(what2, 260), zh: '' });
      }
    }catch(e){}
  }

  function parse(proofMd, src, dst){
    var items = [], seen = {};
    var secs = _sections(proofMd);
    secs.forEach(function(sec){
      if(/^词条\s*[:：]/.test(sec.title)){
        _parseTermHeading(sec.title, sec.lines, items, seen);
        return;
      }
      if(/术语|争议|延伸/.test(sec.title)) _parseTermSection(sec, items, seen);
      if(/注释建议|译者注|尾注/.test(sec.title)) _parseNoteSection(sec, items, seen);
    });
    // 兜底：输出里若用粗体「**词条：X**」而不是标题，直接从全文扫块
    var plain = String(proofMd || '').replace(/\*\*/g, '');
    var reB = /(?:^|\n)\s*(?:[·•\-*]\s*)?词条\s*[:：]\s*([^\n]{1,80})\n([\s\S]*?)(?=\n\s*(?:[·•\-*]\s*)?词条\s*[:：]|\n\s*#{1,4}\s|$)/g;
    var mb;
    while((mb = reB.exec(plain))){
      _pushTermBlock(mb[1], mb[2].split('\n'), items, seen, mb[1]);
    }
    // 输出里没有术语段时，从译文前的原文里补本地词库
    if(src) _libraryItems(src, proofMd, items, seen);
    return items.slice(0, MAX_ITEMS);
  }

  function formatItem(it){
    var lines = [];
    lines.push('名称：' + (it.name || ''));
    lines.push('原文：' + (it.orig || ''));
    lines.push('是什么：' + (it.what || ''));
    var zh = _zhText(it);
    // 中文语境与其一致（或等同于名称/原文）时不体现
    if(zh){
      lines.push('中文语境：' + zh);
    }
    return lines.join('\n');
  }

  function _copy(text){
    var done = function(){ try{ if(typeof toast === 'function') toast('已复制到剪贴板'); }catch(e){} };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done).catch(function(){ _copyFallback(text); done(); });
    } else { _copyFallback(text); done(); }
  }
  function _copyFallback(text){
    try{
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }catch(e){}
  }

  function _ensureBox(out){
    var old = out.querySelector('#tn-box'); if(old) old.remove();
    var box = document.createElement('div');
    box.id = 'tn-box'; box.className = 'tn-box';
    out.appendChild(box);
    return box;
  }

  function render(opts){
    opts = opts || {};
    var out = document.getElementById('out'); if(!out) return [];
    var items = parse(opts.proof || '', opts.src || '', opts.dst || '');
    lastItems = items;
    var box = out.querySelector('#tn-box');
    if(!items.length){ if(box) box.remove(); return []; }
    box = _ensureBox(out);
    box.innerHTML =
      '<div class="tn-head">' +
        '<span class="tn-title">📝 译者注 · 术语 <span class="tn-count">' + items.length + ' 条</span></span>' +
        '<span class="tn-hint">点条目可选中；每条可单独复制</span>' +
        '<span class="tn-btns"><button class="btn gray sm" id="tn-copy-sel">复制选中</button><button class="btn pri sm" id="tn-copy-all">复制全部</button></span>' +
      '</div>' +
      '<div class="tn-list">' +
        items.map(function(it, i){
          var zh = _zhText(it);
          var showZh = !!zh;
          return '<div class="tn-item" data-i="' + i + '" tabindex="0">' +
            '<div class="tn-body">' +
              '<div class="tn-row"><span class="tn-k">名称</span><b class="tn-name">' + esc(it.name) + '</b><span class="tn-orig">原文：<code>' + esc(it.orig) + '</code></span></div>' +
              '<div class="tn-row"><span class="tn-k">是什么</span><span>' + esc(it.what) + '</span></div>' +
              (showZh ? '<div class="tn-row"><span class="tn-k">中文语境</span><span>' + esc(zh) + '</span></div>' : '') +
            '</div>' +
            '<button class="btn gray sm tn-copy" data-ci="' + i + '">复制</button>' +
          '</div>';
        }).join('') +
      '</div>';
    function bind(){
      box.querySelectorAll('.tn-item').forEach(function(el){
        el.onclick = function(e){
          if(e.target && e.target.closest && e.target.closest('.tn-copy')) return;
          el.classList.toggle('sel');
        };
      });
      box.querySelectorAll('.tn-copy').forEach(function(btn){
        btn.onclick = function(e){
          e.stopPropagation();
          var it = items[+btn.dataset.ci]; if(it) _copy(formatItem(it));
        };
      });
      var all = box.querySelector('#tn-copy-all');
      if(all) all.onclick = function(){ _copy(items.map(formatItem).join('\n\n')); };
      var sel = box.querySelector('#tn-copy-sel');
      if(sel) sel.onclick = function(){
        var picked = Array.from(box.querySelectorAll('.tn-item.sel')).map(function(el){ return items[+el.dataset.i]; }).filter(Boolean);
        if(!picked.length){ if(typeof toast === 'function') toast('先点选要复制的条目', 'w'); return; }
        _copy(picked.map(formatItem).join('\n\n'));
      };
    }
    bind();
    try{ localStorage.setItem(LS_TN, JSON.stringify({ t: Date.now(), src: String(opts.src || '').slice(0, 120), items: items })); }catch(e){}
    return items;
  }

  function restore(proof, src, dst){
    // 重新解析（不调模型）；若解析不到则沿用本会话缓存
    var items = parse(proof || '', src || '', dst || '');
    if(!items.length){
      try{
        var c = JSON.parse(localStorage.getItem(LS_TN) || 'null');
        if(c && Array.isArray(c.items) && c.src === String(src || '').slice(0, 120)) items = c.items;
      }catch(e){}
    }
    lastItems = items;
    var out = document.getElementById('out'); if(!out) return items;
    if(!items.length){ var ob = out.querySelector('#tn-box'); if(ob) ob.remove(); return []; }
    var box = _ensureBox(out);
    box.innerHTML =
      '<div class="tn-head"><span class="tn-title">📝 译者注 · 术语 <span class="tn-count">' + items.length + ' 条</span></span>' +
      '<span class="tn-hint">上次校对生成</span><span class="tn-btns"><button class="btn gray sm" id="tn-copy-sel">复制选中</button><button class="btn pri sm" id="tn-copy-all">复制全部</button></span></div>' +
      '<div class="tn-list">' + items.map(function(it, i){
        var zh = _zhText(it);
        var showZh = !!zh;
        return '<div class="tn-item" data-i="' + i + '" tabindex="0"><div class="tn-body">' +
          '<div class="tn-row"><span class="tn-k">名称</span><b class="tn-name">' + esc(it.name) + '</b><span class="tn-orig">原文：<code>' + esc(it.orig) + '</code></span></div>' +
          '<div class="tn-row"><span class="tn-k">是什么</span><span>' + esc(it.what) + '</span></div>' +
          (showZh ? '<div class="tn-row"><span class="tn-k">中文语境</span><span>' + esc(zh) + '</span></div>' : '') +
          '</div><button class="btn gray sm tn-copy" data-ci="' + i + '">复制</button></div>';
      }).join('') + '</div>';
    box.querySelectorAll('.tn-item').forEach(function(el){
      el.onclick = function(e){ if(e.target && e.target.closest && e.target.closest('.tn-copy')) return; el.classList.toggle('sel'); };
    });
    box.querySelectorAll('.tn-copy').forEach(function(btn){ btn.onclick = function(e){ e.stopPropagation(); var it = items[+btn.dataset.ci]; if(it) _copy(formatItem(it)); }; });
    var all = box.querySelector('#tn-copy-all'); if(all) all.onclick = function(){ _copy(items.map(formatItem).join('\n\n')); };
    var sel = box.querySelector('#tn-copy-sel');
    if(sel) sel.onclick = function(){
      var picked = Array.from(box.querySelectorAll('.tn-item.sel')).map(function(el){ return items[+el.dataset.i]; }).filter(Boolean);
      if(!picked.length){ if(typeof toast === 'function') toast('先点选要复制的条目', 'w'); return; }
      _copy(picked.map(formatItem).join('\n\n'));
    };
    return items;
  }

  function current(proof, src, dst){
    var items = parse(proof || '', src || '', dst || '');
    if(!items.length && lastItems.length) items = lastItems;
    if(!items.length){
      try{
        var c = JSON.parse(localStorage.getItem(LS_TN) || 'null');
        if(c && Array.isArray(c.items) && c.items.length && (!src || c.src === String(src || '').slice(0, 120))) items = c.items;
      }catch(e){}
    }
    return items || [];
  }
  function toMarkdown(list){
    list = list || lastItems || [];
    if(!list.length) return '';
    return '## 译者注 · 术语\n\n' + list.map(formatItem).join('\n\n');
  }
  window.TranslatorNotes = { render: render, restore: restore, parse: parse, current: current, toMarkdown: toMarkdown, formatItem: formatItem, copyAll: function(){ var box = document.getElementById('tn-box'); if(box){ var b = box.querySelector('#tn-copy-all'); if(b) b.click(); } } };
})();
