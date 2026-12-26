/* ═══════════════════════════════════════════════════════════════
   v4.61.0 文件保险库（IndexedDB）
   解决：刷新/更新后上传的原文件（EPUB/DOCX 二进制）与任务快照丢失。
   - files 仓库：按槽位保存原始文件 ArrayBuffer（tsSrc/src/dst）
   - kv 仓库：每次 saveTask 后备份完整任务快照（大书超 localStorage 配额也能恢复）
   - 启动恢复：localStorage 与保险库快照取较新者；原文件补回 _epub/_zipBytes
   ═══════════════════════════════════════════════════════════════ */
(function(){
  var DB_NAME = 'tp-file-vault';
  var DB_VER = 2; // v4.65：新增 books 仓库（多书续译看板/存储管理）
  var _dbP = null;

  function openDB(){
    if(_dbP) return _dbP;
    _dbP = new Promise(function(res, rej){
      if(!window.indexedDB){ rej(new Error('indexedDB unavailable')); return; }
      var rq = indexedDB.open(DB_NAME, DB_VER);
      rq.onupgradeneeded = function(){
        var db = rq.result;
        if(!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'key' });
        if(!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
        if(!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      };
      rq.onsuccess = function(){ res(rq.result); };
      rq.onerror = function(){ rej(rq.error || new Error('idb open error')); };
    });
    return _dbP;
  }

  function withStore(name, mode, fn){
    return openDB().then(function(db){
      return new Promise(function(res, rej){
        var tx;
        try{ tx = db.transaction(name, mode); }catch(e){ rej(e); return; }
        var out;
        tx.oncomplete = function(){ res(out); };
        tx.onerror = function(){ rej(tx.error); };
        tx.onabort = function(){ rej(tx.error); };
        var rq;
        try{ rq = fn(tx.objectStore(name)); }catch(e){ rej(e); return; }
        if(rq && typeof rq === 'object'){
          rq.onsuccess = function(){ out = rq.result; };
          rq.onerror = function(){ rej(rq.error); };
        }
      });
    });
  }

  function fvPutFile(side, file){
    if(!file || !window.indexedDB) return Promise.resolve(false);
    return file.arrayBuffer().then(function(buf){
      var rec = {
        key: side,
        name: file.name || '',
        type: file.type || '',
        lastModified: file.lastModified || Date.now(),
        size: file.size || buf.byteLength,
        buffer: buf,
        savedAt: Date.now()
      };
      return withStore('files', 'readwrite', function(os){ return os.put(rec); }).then(function(){ return true; });
    }).catch(function(){ return false; });
  }

  function fvGetFile(side){
    if(!window.indexedDB) return Promise.resolve(null);
    return withStore('files', 'readonly', function(os){ return os.get(side); }).catch(function(){ return null; });
  }

  function fvDelFile(side){
    if(!window.indexedDB) return Promise.resolve(false);
    return withStore('files', 'readwrite', function(os){ return os.delete(side); }).then(function(){ return true; }).catch(function(){ return false; });
  }

  // 任务快照：异步合并写入（避免频繁大对象写入卡顿；刷新/隐藏前强制落盘）
  var _taskTimer = null;
  var _pendingSnap = null;
  function writeTaskNow(snap){
    if(!snap || !window.indexedDB) return;
    var rec = { key: 'task', t: snap.t || Date.now(), snap: snap, savedAt: Date.now() };
    withStore('kv', 'readwrite', function(os){ return os.put(rec); }).catch(function(){});
  }
  function fvSaveTask(snap){
    _pendingSnap = snap;
    if(_taskTimer) return;
    _taskTimer = setTimeout(function(){
      _taskTimer = null;
      var s = _pendingSnap; _pendingSnap = null;
      writeTaskNow(s);
    }, 180);
  }
  function fvFlushTask(){
    if(!_pendingSnap) return;
    if(_taskTimer){ clearTimeout(_taskTimer); _taskTimer = null; }
    var s = _pendingSnap; _pendingSnap = null;
    writeTaskNow(s);
  }
  function fvLoadTask(){
    if(!window.indexedDB) return Promise.resolve(null);
    return withStore('kv', 'readonly', function(os){ return os.get('task'); }).then(function(rec){ return rec && rec.snap ? rec.snap : null; }).catch(function(){ return null; });
  }
  function fvDeleteTask(){
    _pendingSnap = null;
    if(_taskTimer){ clearTimeout(_taskTimer); _taskTimer = null; }
    if(!window.indexedDB) return Promise.resolve(false);
    return withStore('kv', 'readwrite', function(os){ return os.delete('task'); }).then(function(){ return true; }).catch(function(){ return false; });
  }

  // 把保险库里的原始文件补回运行态字段（_epub / _zipBytes / 其他以下划线开头的缓存）
  function fvHydrateSide(side, obj){
    if(!obj) return Promise.resolve(false);
    if(side === 'tsSrc' && obj.kind === 'epub' && obj._epub) return Promise.resolve(true);
    if((side === 'src' || side === 'dst') && obj.kind === 'docx' && obj._zipBytes) return Promise.resolve(true);
    if(!window.indexedDB) return Promise.resolve(false);
    var parseSide = (side === 'dst') ? 'dst' : 'src';
    return fvGetFile(side).then(function(rec){
      if(!rec || (obj.fileName && rec.name !== obj.fileName)){
        // 发送校对时会共享对象，但二进制可能只存在另一槽位；按文件名再找一次
        var alt = (side === 'tsSrc') ? 'src' : 'tsSrc';
        return fvGetFile(alt).then(function(r2){
          if(r2 && (!obj.fileName || r2.name === obj.fileName)) return r2;
          return null;
        });
      }
      return rec;
    }).then(function(rec){
      if(!rec || !rec.buffer) return false;
      if(obj.kind === 'docx'){
        try{ obj._zipBytes = rec.buffer.slice(0); return true; }catch(e){ return false; }
      }
      if(obj.kind === 'epub'){
        var f;
        try{ f = new File([rec.buffer], rec.name || obj.fileName || 'book.epub', { type: rec.type || 'application/epub+zip', lastModified: rec.lastModified || Date.now() }); }
        catch(e){ return false; }
        if(typeof parseEpub !== 'function') return false;
        return parseEpub(f).then(function(parsed){
          if(!parsed || parsed.kind !== 'epub' || !parsed._epub) return false;
          obj._epub = parsed._epub;
          if(Array.isArray(obj.chapters)){
            for(var i = 0; i < obj.chapters.length; i++){
              var pc = parsed.chapters[i];
              if(!pc) continue;
              if(!obj.chapters[i].xhtml) obj.chapters[i].xhtml = pc.xhtml;
              if(!obj.chapters[i]._xhtml) obj.chapters[i]._xhtml = pc._xhtml;
            }
          }
          return true;
        }).catch(function(){ return false; });
      }
      // 其它类型（PDF/图片）：重新解析并只补运行态缓存，不覆盖已保存的译文文本
      var f2;
      try{ f2 = new File([rec.buffer], rec.name || obj.fileName || 'file', { type: rec.type || '', lastModified: rec.lastModified || Date.now() }); }
      catch(e){ return false; }
      if(typeof parseFile !== 'function') return false;
      return parseFile(f2, parseSide).then(function(parsed){
        for(var k in parsed){
          if(k.charAt(0) === '_' && obj[k] === undefined) obj[k] = parsed[k];
        }
        return true;
      }).catch(function(){ return false; });
    }).catch(function(){ return false; });
  }

  function fvHydrateRestored(){
    var jobs = [];
    if(typeof TS_FILES !== 'undefined' && TS_FILES && TS_FILES.src){
      jobs.push(fvHydrateSide('tsSrc', TS_FILES.src).then(function(ok){
        if(!ok) return;
        try{ if(typeof tsRenderSrcBar === 'function') tsRenderSrcBar(); }catch(e){}
        try{
          if(typeof TS_LAST_OUT !== 'undefined' && TS_LAST_OUT){
            var act = document.querySelector('#ts-actions');
            if(act){ act.hidden = false; act.style.display = 'flex'; }
            if(TS_FILES.src.kind === 'epub' && TS_FILES.src._epub){
              var db = document.querySelector('#ts-btn-docout');
              if(db) db.disabled = false;
            }
          }
        }catch(e){}
      }));
    }
    if(typeof __TP_FILES !== 'undefined' && __TP_FILES){
      ['src', 'dst'].forEach(function(side){
        if(!__TP_FILES[side]) return;
        jobs.push(fvHydrateSide(side, __TP_FILES[side]).then(function(ok){
          if(!ok) return;
          try{ if(typeof renderFileBar === 'function') renderFileBar(side); }catch(e){}
        }));
      });
    }
    return Promise.all(jobs);
  }

  function fvClearAll(){
    if(!window.indexedDB) return Promise.resolve(false);
    return openDB().then(function(db){
      return new Promise(function(res){
        try{
          var tx = db.transaction(['files', 'kv', 'books'], 'readwrite');
          tx.objectStore('files').clear();
          tx.objectStore('kv').clear();
          if(tx.objectStore('books')) tx.objectStore('books').clear();
          tx.oncomplete = function(){ res(true); };
          tx.onerror = function(){ res(false); };
          tx.onabort = function(){ res(false); };
        }catch(e){ res(false); }
      });
    }).catch(function(){ return false; });
  }


  /* ── v4.65 通用仓库访问 + 多书书架（books） ── */
  function fvRawAll(store){
    if(!window.indexedDB) return Promise.resolve([]);
    return withStore(store, 'readonly', function(os){ return os.getAll(); }).then(function(r){ return r || []; }).catch(function(){ return []; });
  }
  function fvRawGet(store, key){
    if(!window.indexedDB) return Promise.resolve(null);
    return withStore(store, 'readonly', function(os){ return os.get(key); }).then(function(r){ return r || null; }).catch(function(){ return null; });
  }
  function fvRawPut(store, rec){
    if(!window.indexedDB || !rec) return Promise.resolve(false);
    return withStore(store, 'readwrite', function(os){ return os.put(rec); }).then(function(){ return true; }).catch(function(){ return false; });
  }
  function fvRawDel(store, key){
    if(!window.indexedDB) return Promise.resolve(false);
    return withStore(store, 'readwrite', function(os){ return os.delete(key); }).then(function(){ return true; }).catch(function(){ return false; });
  }
  function fvBookPut(rec){
    if(!rec || !rec.id) return Promise.resolve(false);
    return fvRawPut('books', rec);
  }
  function fvBookGet(id){ return fvRawGet('books', id); }
  function fvBookDel(id){ return fvRawDel('books', id); }
  function fvBookAll(){
    return fvRawAll('books').then(function(list){
      return list.slice().sort(function(a,b){ return (b.updatedAt||0) - (a.updatedAt||0); });
    });
  }

  window.fvRawAll = fvRawAll;
  window.fvRawGet = fvRawGet;
  window.fvRawPut = fvRawPut;
  window.fvRawDel = fvRawDel;
  window.fvBookPut = fvBookPut;
  window.fvBookGet = fvBookGet;
  window.fvBookDel = fvBookDel;
  window.fvBookAll = fvBookAll;

  window.fvPutFile = fvPutFile;
  window.fvGetFile = fvGetFile;
  window.fvDelFile = fvDelFile;
  window.fvSaveTask = fvSaveTask;
  window.fvFlushTask = fvFlushTask;
  window.fvLoadTask = fvLoadTask;
  window.fvDeleteTask = fvDeleteTask;
  window.fvHydrateSide = fvHydrateSide;
  window.fvHydrateRestored = fvHydrateRestored;
  window.fvClearAll = fvClearAll;

  window.addEventListener('pagehide', fvFlushTask);
  window.addEventListener('beforeunload', fvFlushTask);
  document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'hidden') fvFlushTask(); });
})();
