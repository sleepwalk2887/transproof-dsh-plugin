/* ═══════════════════════════════════════════════════════════════
   v4.65.0 多书续译书架 + 在线存储管理
   - 每本书一个「文件夹」记录在 IndexedDB books 仓库（快照 + 原文件副本 bk:<id>:<side>）
   - 启动：开屏问候之后自动展开书架卡片（逐条错峰入场），点一本直接续译，无需重新扫描
   - 存储管理页：按书列出文件夹（保存备份 / 重命名 / 删除 / 打开）、缓存清单与一键清理
   ═══════════════════════════════════════════════════════════════ */
(function(){
  var _activeBookId = null;
  var _touchChain = Promise.resolve();
  var _overlayBooks = [];
  var CACHE_KEYS = [
    ['tp.history', '校对历史记录'],
    ['tp.fb.log', '反馈弹窗草稿'],
    ['tp.snapshot', '校对快照'],
    ['tp.sentence', '逐句评分缓存'],
    ['tp.sampleqa', '抽样质检缓存'],
    ['tp.bookproof', '整书校对缓存'],
    ['tp.audit', '体检缓存'],
    ['tp.book', '整书断点（旧）'],
    ['tp.task', '当前任务快照']
  ];

  function _lsSnap(){
    try{ var raw = localStorage.getItem('tp.task'); if(raw){ var s = JSON.parse(raw); if(s && typeof s === 'object') return s; } }catch(e){}
    return null;
  }
  function _pickFile(snap){
    var fs = (snap && snap.files) || {};
    var order = ['tsSrc', 'src', 'dst'];
    for(var i = 0; i < order.length; i++){
      var f = fs[order[i]];
      if(f && f.fileName) return f;
    }
    return null;
  }
  function _sideOf(snap, f){
    var fs = (snap && snap.files) || {};
    for(var i = 0; i < 3; i++){
      var k = ['tsSrc', 'src', 'dst'][i];
      if(fs[k] && fs[k].fileName === f.fileName && (fs[k].kind || '') === (f.kind || '')) return k;
    }
    return 'tsSrc';
  }
  function _hasTask(s){
    if(!s) return false;
    var w = s.work || {}, t = s.trans || {}, fs = s.files || {};
    return !!(w.src || w.dst || w.out || t.src || t.out || fs.src || fs.dst || fs.tsSrc);
  }
  function dockBookId(f){
    var chs = (f && f.chapters) || [];
    var sig = (f.fileName || '') + '|' + (f.kind || '') + '|' + chs.length + '|' + chs.slice(0, 3).map(function(c){ return (c && c.title) || ''; }).join('~');
    var h = 5381;
    for(var i = 0; i < sig.length; i++){ h = ((h << 5) + h + sig.charCodeAt(i)) | 0; }
    return 'b' + (h >>> 0).toString(36);
  }
  function dockProgress(snap){
    var f = _pickFile(snap);
    var chs = (f && f.chapters) || [];
    var total = chs.length || (f ? 1 : 0);
    var done = 0;
    for(var i = 0; i < chs.length; i++){
      var c = chs[i] || {};
      if(c._translated || c._srcText) done++;
    }
    if(!chs.length && f && snap && snap.trans && snap.trans.out) done = 1;
    if(done > total) done = total;
    var next = -1;
    for(var j = 0; j < chs.length; j++){
      var c2 = chs[j] || {};
      if(!(c2._translated || c2._srcText)){ next = j; break; }
    }
    if(next < 0) next = 0;
    return { total: total, done: done, nextIdx: next, pct: total ? Math.round(done / total * 100) : 0 };
  }
  function dockBookSize(rec, filesRaw){
    var sz = 0;
    try{ sz += (JSON.stringify(rec.snapshot || {}) || '').length * 2; }catch(e){}
    (filesRaw || []).forEach(function(f){ if(f && String(f.key || '').indexOf('bk:' + rec.id + ':') === 0) sz += (f.size || (f.buffer && f.buffer.byteLength) || 0); });
    return sz;
  }
  function _fmtSize(n){
    n = n || 0;
    if(n < 1024) return n + ' B';
    if(n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }
  function _fmtTime(t){
    try{ return new Date(t || Date.now()).toLocaleString('zh-CN', { month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' }); }catch(e){ return ''; }
  }

  function _doTouch(snap){
    try{
      if(!_hasTask(snap)) return Promise.resolve();
      var f = _pickFile(snap);
      if(!f || !f.fileName) return Promise.resolve();
      var id = dockBookId(f);
      _activeBookId = id; // 始终跟随当前正在编辑的书，避免切换书籍后写回上一本
      return fvBookGet(id).then(function(prev){
        var now = snap.t || Date.now();
        var rec = {
          id: id,
          fileName: f.fileName,
          kind: f.kind || '',
          name: (prev && prev.name) || String(f.fileName).replace(/\.[^.]+$/, '') || f.fileName,
          snapshot: snap,
          updatedAt: now,
          createdAt: (prev && prev.createdAt) || now,
          fileSigs: (prev && prev.fileSigs) || {}
        };
        var jobs = ['tsSrc', 'src', 'dst'].map(function(side){
          var sf = snap.files && snap.files[side];
          if(!sf || !sf.fileName) return Promise.resolve();
          return fvGetFile(side).then(function(legacy){
            if(!legacy || legacy.name !== sf.fileName || !legacy.buffer) return;
            var sig = legacy.savedAt || 0;
            if(rec.fileSigs[side] === sig) return;
            return fvRawPut('files', Object.assign({}, legacy, { key: 'bk:' + id + ':' + side })).then(function(ok){
              if(ok) rec.fileSigs[side] = sig;
            });
          });
        });
        return Promise.all(jobs).then(function(){ return fvBookPut(rec); });
      });
    }catch(e){ return Promise.resolve(); }
  }
  function dockTouchTask(snap){
    var run = _touchChain.then(function(){ return _doTouch(snap); }).catch(function(){});
    _touchChain = run;
    // 落盘完成后主动刷新当前可见的书架/文件柜/开屏书架，避免页面停留在旧进度
    run.then(_refreshViews).catch(function(){});
    return run;
  }

  function _kindLabel(k){ return ({ epub:'EPUB', docx:'DOCX', pdf:'PDF', txt:'TXT', md:'MD' })[k] || String(k || '文件').toUpperCase(); }
  function _kindIcon(k){ return ({ epub:'📖', docx:'📄', pdf:'📕', txt:'📝' })[k] || '📘'; }

  function _cardHtml(b, idx, ctx){
    var p = dockProgress(b.snapshot);
    var pct = p.pct;
    var doneTxt = p.total ? ('已译 ' + p.done + ' / ' + p.total + ' 章（' + pct + '%）') : '文本任务';
    var btn = p.total && p.done >= p.total ? '重新打开' : ('继续翻译 · 第 ' + (p.nextIdx + 1) + ' 章');
    var delay = (0.18 + Math.min(idx, 8) * 0.11).toFixed(2);
    return '<div class="dock-card" data-id="' + esc(b.id) + '" style="animation-delay:' + delay + 's">' +
      '<div class="dock-ico">' + _kindIcon(b.kind) + '</div>' +
      '<div class="dock-mid">' +
        '<div class="dock-title">' + esc(b.name || b.fileName) + '<span class="dock-tag">' + esc(_kindLabel(b.kind)) + '</span></div>' +
        '<div class="dock-meta">' + esc(b.fileName || '') + ' · ' + doneTxt + ' · ' + _fmtTime(b.updatedAt) + '</div>' +
        '<div class="dock-bar"><i style="width:' + pct + '%"></i></div>' +
      '</div>' +
      '<div class="dock-acts">' +
        '<button class="btn pri sm" data-open' + (ctx === 'overlay' && idx === 0 ? ' id="resume-yes"' : '') + '>' + btn + '</button>' +
        '<button class="btn gray sm" data-backup title="下载这本书的备份文件（可另存/迁移）">💾 保存</button>' +
        (ctx !== 'overlay' ? '<button class="btn gray sm" data-rename title="给文件夹改名">✏️</button><button class="btn gray sm" data-del title="删除这本书及缓存">🗑</button>' : '') +
      '</div>' +
    '</div>';
  }

  function _bindCardEvents(root, ctx){
    if(!root) return;
    root.querySelectorAll('.dock-card').forEach(function(card){
      var id = card.dataset.id;
      var o = card.querySelector('[data-open]'); if(o) o.onclick = function(){ dockOpenBook(id); };
      var bk = card.querySelector('[data-backup]'); if(bk) bk.onclick = function(){ dockBackupBook(id); };
      var rn = card.querySelector('[data-rename]'); if(rn) rn.onclick = function(){ dockRenameBook(id); };
      var dl = card.querySelector('[data-del]'); if(dl) dl.onclick = function(){ dockDeleteBook(id); };
    });
  }

  function _overlayEl(){
    var el = document.getElementById('dock-ov');
    if(el) return el;
    el = document.createElement('div');
    el.id = 'dock-ov';
    el.className = 'dock-ov';
    document.body.appendChild(el);
    return el;
  }
  function dockShowOverlay(books){
    _overlayBooks = books || _overlayBooks || [];
    var el = _overlayEl();
    var hour = (typeof spGreeting === 'function') ? spGreeting() : '你好';
    el.innerHTML = '<div class="dock-panel" role="dialog" aria-label="继续翻译书架">' +
      '<button class="dock-x" id="dock-close" title="关闭">✕</button>' +
      '<div class="dock-head">' +
        '<div class="dock-deco">✦ ── ◆ ── ✧</div>' +
        '<div class="dock-hi">' + esc(hour) + '，继续哪一本？</div>' +
        '<div class="dock-sub">共 <b>' + _overlayBooks.length + '</b> 本进行中 · 点一本直接接着翻，扫描结果和进度都还在</div>' +
      '</div>' +
      '<div class="dock-list" id="dock-list">' +
        (_overlayBooks.length ? _overlayBooks.map(function(b, i){ return _cardHtml(b, i, 'overlay'); }).join('') : '<div class="dock-empty">书架还是空的，上传一本书开始吧</div>') +
      '</div>' +
      '<div class="dock-foot">' +
        '<button class="btn gray sm" id="dock-store">🗂 存储管理</button>' +
        '<button class="btn gray sm" id="dock-upload">＋ 上传新书</button>' +
        '<span class="dock-tip">进度与文件只保存在本机浏览器，不上传</span>' +
      '</div>' +
    '</div>';
    _bindCardEvents(el.querySelector('#dock-list'), 'overlay');
    // 开屏问候还在播放时：书架先进入 pending（DOM 已可被脚本/测试访问），等开屏淡出再显示并逐条入场
    var spNow = document.getElementById('tp-splash');
    if(spNow){
      el.classList.add('pending');
      setTimeout(function(){
        if(!el.classList.contains('pending')) return;
        el.classList.remove('pending');
        el.classList.add('on');
      }, 3350);
    } else {
      el.classList.remove('pending');
      el.classList.add('on');
    }
    var x = el.querySelector('#dock-close'); if(x) x.onclick = dockHideOverlay;
    el.onclick = function(e){ if(e.target === el) dockHideOverlay(); };
    var st = el.querySelector('#dock-store'); if(st) st.onclick = function(){ dockHideOverlay(); var b = document.querySelector('nav button[data-page="p-store"]'); if(b) b.click(); };
    var up = el.querySelector('#dock-upload'); if(up) up.onclick = function(){ dockHideOverlay(); var b = document.querySelector('nav button[data-page="p-trans"]'); if(b) b.click(); };
  }
  function dockHideOverlay(){
    var el = document.getElementById('dock-ov');
    if(el){ el.classList.remove('on'); el.classList.remove('pending'); }
  }
  async function _refreshViews(){
    // 等待所有排队中的书架写入完成，再读取最新快照
    try{ await _touchChain; }catch(e){}
    var ov = document.getElementById('dock-ov');
    if(ov && ov.classList.contains('on')){
      try{ var list = await fvBookAll(); _overlayBooks = list; dockShowOverlay(list); }catch(e){}
    }
    var sp = document.getElementById('p-dock'), sb = document.getElementById('shelf-list');
    if(typeof dockRenderShelf === 'function' && sb && (!sp || sp.classList.contains('on'))){ try{ await dockRenderShelf(); }catch(e){} }
    var tp = document.getElementById('p-store'), tb = document.getElementById('store-books');
    if(typeof storeRender === 'function' && tb && (!tp || tp.classList.contains('on'))){ try{ storeRender(); }catch(e){} }
  }

  async function dockOpenBook(id){
    var rec = await fvBookGet(id);
    if(!rec || !rec.snapshot){ toast('这本书的存档已不存在', 'e'); return; }
    try{
      for(var i = 0; i < 3; i++){
        var side = ['tsSrc', 'src', 'dst'][i];
        var sf = rec.snapshot.files && rec.snapshot.files[side];
        if(sf){
          var bk = await fvRawGet('files', 'bk:' + id + ':' + side);
          if(bk && bk.buffer){ bk = Object.assign({}, bk, { key: side }); await fvRawPut('files', bk); }
        } else {
          var lg = await fvGetFile(side);
          if(lg && lg.name && rec.fileName && lg.name !== rec.fileName) await fvDelFile(side);
        }
      }
    }catch(e){}
    _activeBookId = id;
    restoreTask(rec.snapshot);
    // 直接定位到下一章，不用重新上传/扫描
    try{
      var p = dockProgress(rec.snapshot);
      var tf = TS_FILES.src;
      if(tf && tf.chapters && tf.chapters.length){
        var idx = p.nextIdx;
        var c = tf.chapters[idx];
        var sel = document.getElementById('ts-chapSel');
        if(sel) sel.value = String(idx);
        if(c) document.getElementById('ts-src').value = c._srcText || c.text || '';
        var stat = document.getElementById('ts-srcStat');
        if(stat) stat.textContent = '已恢复：' + tf.chapters.length + ' 章节 · 已译 ' + p.done + ' · 定位到第 ' + (idx + 1) + ' 章';
      }
    }catch(e){}
    var tb = document.querySelector('nav button[data-page="p-trans"]'); if(tb) tb.click();
    dockHideOverlay();
    toast('已恢复《' + (rec.name || rec.fileName) + '》，无需重新扫描', 'ok');
  }

  async function dockRenderShelf(){
    var box = document.getElementById('shelf-list'); if(!box) return;
    try{ await _touchChain; }catch(e){}
    var list = await fvBookAll();
    var cnt = document.getElementById('shelf-count'); if(cnt) cnt.textContent = '共 ' + list.length + ' 本';
    if(!list.length){ box.innerHTML = '<div class="dock-empty">还没有进行中的书。到「翻译工作台」上传 EPUB / DOCX / PDF 后会自动出现在这里。</div>'; return; }
    box.innerHTML = list.map(function(b, i){ return _cardHtml(b, i, 'shelf'); }).join('');
    _bindCardEvents(box, 'shelf');
  }

  function _bufToB64(buf){
    var bytes = new Uint8Array(buf || new ArrayBuffer(0));
    var parts = [], chunk = 0x8000;
    for(var i = 0; i < bytes.length; i += chunk){
      parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
    }
    return btoa(parts.join(''));
  }
  function _download(name, text, mime){
    var blob = new Blob([text], { type: mime || 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(url); if(a.parentNode) a.parentNode.removeChild(a); }, 600);
  }
  async function dockBackupBundle(id){
    var rec = await fvBookGet(id); if(!rec) return null;
    var raw = await fvRawAll('files');
    var files = [];
    for(var i = 0; i < raw.length; i++){
      var f = raw[i];
      if(!f || String(f.key || '').indexOf('bk:' + id + ':') !== 0) continue;
      files.push({ side: String(f.key).split(':')[2], name: f.name || '', type: f.type || '', lastModified: f.lastModified || 0, size: f.size || 0, b64: _bufToB64(f.buffer) });
    }
    return { format: 'transproof-book-backup', version: 1, exportedAt: Date.now(), book: rec, files: files };
  }
  async function dockBackupBook(id){
    var bundle = await dockBackupBundle(id);
    if(!bundle){ toast('备份失败：找不到这本书', 'e'); return; }
    var base = (bundle.book.name || bundle.book.fileName || 'book').replace(/[\\/:*?"<>|]/g, '_');
    _download(base + '_译校备份_' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(bundle));
    toast('已保存备份：' + base + '（原文件 + 进度快照）', 'ok');
  }

  function dockRenameBook(id){
    fvBookGet(id).then(function(rec){
      if(!rec) return;
      modal('重命名书籍文件夹', [
        '<div style="font-size:13px;color:var(--tx2);margin-bottom:8px">给《' + esc(rec.name || rec.fileName) + '》起个文件夹名</div>',
        '<input id="store-rename-inp" value="' + esc(rec.name || '') + '" style="width:100%;padding:8px 10px;border:1px solid var(--bd);border-radius:8px;background:var(--bg2);color:var(--tx)" placeholder="文件夹名称">',
        '<div style="display:flex;gap:8px;margin-top:12px"><button class="btn pri" id="store-rename-ok">保存名称</button><button class="btn gray" id="store-rename-cancel">取消</button></div>'
      ].join(''));
      var c = document.getElementById('store-rename-cancel'); if(c) c.onclick = closeModal;
      var ok = document.getElementById('store-rename-ok');
      if(ok) ok.onclick = async function(){
        var v = (document.getElementById('store-rename-inp').value || '').trim();
        if(!v){ toast('名称不能为空', 'e'); return; }
        rec.name = v;
        await fvBookPut(rec);
        closeModal();
        toast('已重命名为《' + v + '》');
        _refreshViews();
      };
    });
  }
  function dockDeleteBook(id){
    fvBookGet(id).then(function(rec){
      if(!rec) return;
      modal('删除书籍文件夹？', [
        '<div style="font-size:13px;color:var(--tx2);line-height:1.9">将删除《' + esc(rec.name || rec.fileName) + '》的文件夹：<br>· 进度快照与已缓存的译稿<br>· 已保存的原文件副本<br>删除后无法从本站恢复（可先点「保存」下载备份）。</div>',
        '<div style="display:flex;gap:8px;margin-top:14px"><button class="btn pri" id="store-del-ok" style="background:var(--warn)">🗑 确认删除</button><button class="btn gray" id="store-del-cancel">取消</button></div>'
      ].join(''));
      var c = document.getElementById('store-del-cancel'); if(c) c.onclick = closeModal;
      var ok = document.getElementById('store-del-ok');
      if(ok) ok.onclick = async function(){
        await dockDeleteBookNow(id);
        closeModal();
        toast('已删除《' + (rec.name || rec.fileName) + '》并释放空间', 'ok');
      };
    });
  }
  async function dockDeleteBookNow(id){
    var raw = await fvRawAll('files');
    for(var i = 0; i < raw.length; i++){
      var f = raw[i];
      if(f && String(f.key || '').indexOf('bk:' + id + ':') === 0) await fvRawDel('files', f.key);
    }
    var rec = await fvBookGet(id);
    await fvBookDel(id);
    if(_activeBookId === id){
      _activeBookId = null;
      try{ localStorage.removeItem('tp.task'); }catch(e){}
      try{ if(typeof fvDeleteTask === 'function') await fvDeleteTask(); }catch(e){}
      if(rec && rec.fileName){
        for(var j = 0; j < 3; j++){
          var side = ['tsSrc', 'src', 'dst'][j];
          var lg = await fvGetFile(side);
          if(lg && lg.name === rec.fileName) await fvDelFile(side);
        }
      }
    }
    _refreshViews();
  }

  function _b64ToBuf(b64){
    var bin = atob(String(b64 || ''));
    var bytes = new Uint8Array(bin.length);
    for(var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
  /* 导出全部书籍文件夹（原文件 + 进度快照）为一个备份包 */
  async function dockExportAll(){
    var list = await fvBookAll();
    var bundles = [];
    for(var i = 0; i < list.length; i++){
      var bd = await dockBackupBundle(list[i].id);
      if(bd) bundles.push(bd);
    }
    var out = { format:'transproof-vault-backup', version:1, exportedAt:Date.now(), bundles:bundles };
    _download('译校文件柜备份_' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(out));
    toast('已导出 ' + bundles.length + ' 本书（含原文件与进度）', 'ok');
    return out;
  }
  /* 导入单个备份或整包；若读取失败直接抛出，由调用方提示 */
  async function dockImportBundle(obj){
    if(!obj || typeof obj !== 'object') throw new Error('不是有效的 JSON 备份文件');
    var items = [];
    if(obj.format === 'transproof-vault-backup' && Array.isArray(obj.bundles)) items = obj.bundles;
    else if(obj.format === 'transproof-book-backup' || obj.book) items = [obj];
    else throw new Error('不是译校助手导出的备份格式');
    var okN = 0;
    for(var i = 0; i < items.length; i++){
      var it = items[i]; var rec = it && it.book;
      if(!rec || !rec.id) continue;
      var now = Date.now();
      var existing = null;
      try{ existing = await fvBookGet(rec.id); }catch(e){}
      var newId = rec.id;
      if(existing){ newId = rec.id + '_' + now.toString(36) + i; }
      var rec2 = Object.assign({}, rec, { id:newId, updatedAt:now, createdAt:(rec.createdAt || now), fileSigs:{} });
      var files = Array.isArray(it.files) ? it.files : [];
      for(var j = 0; j < files.length; j++){
        var f = files[j]; if(!f || !f.side || !f.b64) continue;
        var buf;
        try{ buf = _b64ToBuf(f.b64); }catch(e){ continue; }
        var savedAt = now + j;
        var ok = await fvRawPut('files', { key:'bk:' + newId + ':' + f.side, name:f.name || '', type:f.type || '', lastModified:f.lastModified || 0, size:buf.byteLength, buffer:buf, savedAt:savedAt });
        if(ok) rec2.fileSigs[f.side] = savedAt;
      }
      await fvBookPut(rec2);
      okN++;
    }
    if(!okN) throw new Error('备份里没有可导入的书籍');
    toast('已导入 ' + okN + ' 本书到文件柜', 'ok');
    _refreshViews();
    return okN;
  }
  function _wireStoreTools(){
    var ex = document.getElementById('store-export-all');
    if(ex) ex.onclick = function(){ dockExportAll().catch(function(e){ toast('导出失败：' + (e && e.message ? e.message : e), 'e'); }); };
    var im = document.getElementById('store-import');
    var fi = document.getElementById('store-import-file');
    if(im && fi){
      im.onclick = function(){ fi.value = ''; fi.click(); };
      fi.onchange = function(){
        var file = fi.files && fi.files[0]; if(!file) return;
        var fr = new FileReader();
        fr.onload = function(){
          var obj = null;
          try{ obj = JSON.parse(String(fr.result || '')); }catch(e){ toast('读取失败：文件不是有效 JSON', 'e'); return; }
          dockImportBundle(obj).catch(function(e){ toast('导入失败：' + (e && e.message ? e.message : e), 'e'); });
        };
        fr.onerror = function(){ toast('读取文件失败', 'e'); };
        fr.readAsText(file);
      };
    }
  }

  /* ── 启动入口：开屏问候动画结束后，再逐条展开书架 ── */
  async function dockBoot(){
    var local = _lsSnap();
    var kv = null;
    try{ kv = (typeof fvLoadTask === 'function') ? await fvLoadTask() : null; }catch(e){}
    var s = local;
    if(kv && (!s || (kv.t || 0) > (s.t || 0))) s = kv;
    if(s && _hasTask(s)){ try{ await dockTouchTask(s); }catch(e){} }
    var list = [];
    try{ list = (typeof fvBookAll === 'function') ? await fvBookAll() : []; }catch(e){}
    if(list.length){
      _overlayBooks = list;
      dockShowOverlay(list);
    } else  {
      // 没有任何书时沿用旧逻辑（无快照则什么都不弹）
      try{ await promptResumeTask(); }catch(e){}
    }
  }

  /* ═══════════ 存储管理页 ═══════════ */
  async function _lsUsage(){
    var total = 0;
    try{
      for(var i = 0; i < localStorage.length; i++){
        var k = localStorage.key(i);
        if(!k) continue;
        total += (k.length + String(localStorage.getItem(k) || '').length) * 2;
      }
    }catch(e){}
    return total;
  }
  function _cacheItemHtml(key, label){
    var raw = null;
    try{ raw = localStorage.getItem(key); }catch(e){}
    if(raw === null) return '';
    var kb = _fmtSize(raw.length * 2);
    return '<div class="store-cache-row" data-ckey="' + esc(key) + '">' +
      '<span class="sc-name">' + esc(label) + ' <code>' + esc(key) + '</code></span>' +
      '<span class="sc-size">' + kb + '</span>' +
      '<button class="btn gray sm" data-cdel="' + esc(key) + '">清理</button>' +
    '</div>';
  }
  function storeRender(){
    var box = document.getElementById('store-books'); if(!box) return;
    (async function(){
      try{ await _touchChain; }catch(e){}
      var books = await fvBookAll();
      var raw = await fvRawAll('files');
      var lsUse = await _lsUsage();
      var totalBookSize = 0;
      var cnt = document.getElementById('store-books-count'); if(cnt) cnt.textContent = books.length + ' 个文件夹';
      if(!books.length){
        box.innerHTML = '<div class="dock-empty">还没有书籍文件夹。翻译工作台里上传过的书会自动归档在这里。</div>';
      } else {
        box.innerHTML = books.map(function(b){
          var p = dockProgress(b.snapshot);
          var filesFor = raw.filter(function(f){ return f && String(f.key || '').indexOf('bk:' + b.id + ':') === 0; });
          var size = dockBookSize(b, raw);
          totalBookSize += size;
          var fileRows = filesFor.map(function(f){
            var side = String(f.key).split(':')[2];
            return '<div class="store-file-row"><span>📎 ' + esc(side === 'tsSrc' ? '翻译原文件' : (side === 'src' ? '校对原文' : '待校对译文')) + '：' + esc(f.name || '') + '</span><span>' + _fmtSize(f.size || 0) + '</span></div>';
          }).join('');
          if(!fileRows) fileRows = '<div class="store-file-row"><span>📎 原文件副本：未保存（仅保存了文本进度）</span><span>—</span></div>';
          return '<div class="store-folder" data-id="' + esc(b.id) + '">' +
            '<div class="sf-head">' +
              '<div class="sf-name">📁 ' + esc(b.name || b.fileName) + ' <span class="dock-tag">' + esc(_kindLabel(b.kind)) + '</span></div>' +
              '<div class="sf-size">' + _fmtSize(size) + '</div>' +
            '</div>' +
            '<div class="sf-meta">' + esc(b.fileName || '') + ' · ' + (p.total ? ('已译 ' + p.done + ' / ' + p.total + ' 章（' + p.pct + '%）') : '文本任务') + ' · 更新于 ' + _fmtTime(b.updatedAt) + '</div>' +
            '<div class="sf-files">' + fileRows + '<div class="store-file-row"><span>🧾 进度快照（含章节译文与批注）</span><span>' + _fmtSize((JSON.stringify(b.snapshot || {}) || '').length * 2) + '</span></div></div>' +
            '<div class="sf-acts">' +
              '<button class="btn pri sm" data-sopen="' + esc(b.id) + '">▶ 继续翻译</button>' +
              '<button class="btn gray sm" data-sbackup="' + esc(b.id) + '">💾 保存备份</button>' +
              '<button class="btn gray sm" data-srename="' + esc(b.id) + '">✏️ 重命名</button>' +
              '<button class="btn gray sm" data-sdel="' + esc(b.id) + '">🗑 删除</button>' +
            '</div>' +
          '</div>';
        }).join('');
        box.querySelectorAll('[data-sopen]').forEach(function(x){ x.onclick = function(){ dockOpenBook(x.dataset.sopen); }; });
        box.querySelectorAll('[data-sbackup]').forEach(function(x){ x.onclick = function(){ dockBackupBook(x.dataset.sbackup); }; });
        box.querySelectorAll('[data-srename]').forEach(function(x){ x.onclick = function(){ dockRenameBook(x.dataset.srename); }; });
        box.querySelectorAll('[data-sdel]').forEach(function(x){ x.onclick = function(){ dockDeleteBook(x.dataset.sdel); }; });
      }
      var stat = document.getElementById('store-stat');
      if(stat) stat.textContent = '书籍文件夹共 ' + _fmtSize(totalBookSize) + ' · 本地数据合计 ' + _fmtSize(lsUse + totalBookSize);
      var bar = document.getElementById('store-bar');
      if(bar){
        var pct = Math.min(100, Math.round((lsUse + totalBookSize) / (50 * 1024 * 1024) * 100));
        bar.style.width = Math.max(pct, books.length ? 2 : 0) + '%';
      }
      // 浏览器配额估算（异步补齐）
      var quotaEl = document.getElementById('store-quota');
      if(quotaEl && navigator.storage && navigator.storage.estimate){
        navigator.storage.estimate().then(function(est){
          quotaEl.textContent = '浏览器已用 ' + _fmtSize(est.usage || 0) + ' / 可用配额约 ' + _fmtSize(est.quota || 0);
        }).catch(function(){});
      }
      // 缓存清单
      var cbox = document.getElementById('store-cache');
      if(cbox){
        var html = CACHE_KEYS.map(function(kv){ return _cacheItemHtml(kv[0], kv[1]); }).join('');
        cbox.innerHTML = html || '<div class="dock-empty">没有可清理的临时缓存。</div>';
        cbox.querySelectorAll('[data-cdel]').forEach(function(btn){
          btn.onclick = function(){
            var key = btn.dataset.cdel;
            try{ localStorage.removeItem(key); }catch(e){}
            if(key === 'tp.task'){
              try{ if(typeof fvDeleteTask === 'function') fvDeleteTask(); }catch(e){}
            }
            toast('已清理 ' + key);
            storeRender();
          };
        });
      }
    })();
  }
  function storeClearTemp(){
    var n = 0;
    CACHE_KEYS.forEach(function(kv){
      if(kv[0] === 'tp.task') return;
      try{ if(localStorage.getItem(kv[0]) !== null){ localStorage.removeItem(kv[0]); n++; } }catch(e){}
    });
    toast(n ? ('已清理 ' + n + ' 项临时缓存') : '没有需要清理的缓存');
    storeRender();
  }

  // 绑定存储页按钮
  function _bindStoreUi(){
    var rb = document.getElementById('store-refresh'); if(rb) rb.onclick = storeRender;
    var cb = document.getElementById('store-clean-cache'); if(cb) cb.onclick = storeClearTemp;
    _wireStoreTools();
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _bindStoreUi);
  else _bindStoreUi();

  window.dockBookId = dockBookId;
  window.dockProgress = dockProgress;
  window.dockTouchTask = dockTouchTask;
  window.dockBoot = dockBoot;
  window.dockOpenBook = dockOpenBook;
  window.dockShowOverlay = dockShowOverlay;
  window.dockHideOverlay = dockHideOverlay;
  window.dockRenderShelf = dockRenderShelf;
  window.dockBackupBook = dockBackupBook;
  window.dockBackupBundle = dockBackupBundle;
  window.dockRenameBook = dockRenameBook;
  window.dockDeleteBook = dockDeleteBook;
  window.dockDeleteBookNow = dockDeleteBookNow;
  window.storeRender = storeRender;
  window.storeClearTemp = storeClearTemp;
  window.dockExportAll = dockExportAll;
  window.dockImportBundle = dockImportBundle;
  window._dockState = function(){ return { active: _activeBookId, books: _overlayBooks }; };
})();
