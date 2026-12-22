/* 28-book-proof.js — 整本逐章校对（v4.58.0）
 * 用户设想（反馈 FB-MXDB1RTI-J2R）：校对也像整本翻译一样，自动分章节、逐章校对、生成统一报告。
 * 复用 buildTransSystem（翻译页提示词，已含术语锁定）＋ 追加校对指令；零新增 LLM 依赖。
 */
(function(){
  'use strict';
  const NL = String.fromCharCode(10);
  const LS_BOOKPROOF = 'tp.bookproof';
  if(typeof window === 'undefined') return;

  function bpState(){ try { return JSON.parse(localStorage.getItem(LS_BOOKPROOF) || '{}'); } catch(e){ return {}; } }
  function bpSave(st){ try { localStorage.setItem(LS_BOOKPROOF, JSON.stringify(st)); } catch(e){} }
  function bpClear(){ try { localStorage.removeItem(LS_BOOKPROOF); } catch(e){} }

  // 校对系统提示词：翻译提示词（含术语锁定）+ 校对指令
  function bpSys(){
    let base = '';
    try { base = (typeof buildTransSystem === 'function') ? buildTransSystem(true) : ''; } catch(e){ base = ''; }
    return base + NL + NL +
      '【校对任务】下面给你一段「原文」和一段「译文」。请以校对者身份逐句核对，修正：漏译、增译、误译、术语不一致、标点格式、中式英语、逻辑关系等真实错误。' + NL +
      '【校对硬规矩 — 必须遵守】' + NL +
      '1. 译文没有错就不要列批注；没有把握的地方保留原译，不要为了改而改。' + NL +
      '2. 人名、地名、机构名、术语必须与原文和术语表一致；不得凭印象改名，不得编造外文拼写、生卒年、罗马字；不得把「补外文括注/补全人名/加生卒年/调格式」当成错误，也不要因此改动人名地名。' + NL +
      '3. 只有意思翻错、指错人、事实错误才标为错误；译文正确时保持原样。' + NL +
      '4. 同一人名、同一术语、同一问题全文只列一次，不要重复，不要写「同上」。' + NL +
      '5. 批注要写明修改前原译里的具体片段，不能拿修改后的文字凑数。' + NL +
      '输出严格按下面两段格式，不要加任何额外标题或解释：' + NL +
      '【修订译文】' + NL + '（修订后的译文全文）' + NL +
      '【批注】' + NL + '（每条一行，格式「- 问题描述」；若没有错误，只写「- 无」）';
  }

  // 解析模型输出 → { text, notes }
  function bpParse(raw){
    const s = String(raw || '');
    const ti = s.indexOf('【修订译文】');
    const ni = s.indexOf('【批注】');
    if(ti < 0){ return { text: s.trim(), notes: [] }; }
    const tl = '【修订译文】'.length, nl = '【批注】'.length;
    const text = (ni > ti ? s.slice(ti + tl, ni) : s.slice(ti + tl)).trim();
    let notes = [];
    if(ni >= 0){
      const nseg = s.slice(ni + nl).trim();
      notes = [...new Set(nseg.split(NL).map(x => x.trim()).filter(x => x && x !== '- 无' && x !== '无'))];
    }
    return { text: text, notes: notes };
  }

  function bpProgress(i, total, title){
    try {
      const hint = $('#ts-outHint'); if(hint) hint.textContent = '逐章校对中 · 第 ' + i + '/' + total + ' 章 · ' + (title || '');
      const stat = $('#ts-runStat'); if(stat) stat.textContent = '🔍';
      const bar = $('#ts-book-bar'); if(bar){ bar.style.width = Math.round(i/total*100) + '%'; }
    } catch(e){}
  }

  async function bookProofRun(){
    if(typeof TS_RUNNING !== 'undefined' && TS_RUNNING){ toast('翻译/校对正在进行中，请勿重复点击', 'w'); return; }
    let __bpOwn = false;
    try {
      const f = (typeof TS_FILES !== 'undefined') ? TS_FILES.src : null;
      if(!f || f.kind !== 'epub' || !f.chapters || !f.chapters.length){ toast('请先上传 EPUB 并完成整本翻译', 'e'); return; }
      if(!CFG.apiKey){ toast('请先在「设置」页配置 API Key', 'e'); return; }
      __bpOwn = true;
      if(typeof TS_RUNNING !== 'undefined') TS_RUNNING = true;
      const chs = f.chapters;
      const total = chs.length;
      const allNotes = [];
      const _bpst = bpState();
      let startIdx = (typeof _bpst.proofDone === 'number' && _bpst.proofDone >= 0) ? (_bpst.proofDone + 1) : 0;
      if(startIdx >= total) startIdx = 0;
      let done = startIdx;
      const btn = $('#ts-btn-proof'); if(btn){ btn.disabled = true; }
      const auditOv = (typeof auditOv === 'function') ? auditOv() : undefined;
      const MAXIN = (typeof CFG !== 'undefined' && CFG.maxInChars) ? CFG.maxInChars : 80000;
      const MAXTOK = (typeof CFG !== 'undefined' && CFG.maxTok) ? CFG.maxTok : 16000;
      for(let i = startIdx; i < total; i++){
        const c = chs[i];
        const src = (c._srcText || '').trim();
        const cur = (c.text || '').trim();
        if(!cur){ done++; continue; }
        bpProgress(i + 1, total, c.title || ('第' + (i + 1) + '章'));
        const sys = bpSys();
        const user = '原文：' + NL + src.slice(0, MAXIN) + NL + NL + '译文：' + NL + cur.slice(0, MAXIN);
        try {
          const raw = await callModelSimple(sys, user, MAXTOK, undefined, auditOv);
          const pr = bpParse(raw);
          const nt = (pr.text || '').trim();
          if(nt && nt.length >= Math.max(20, Math.floor(cur.length * 0.45))){
            c.text = nt;
          } else {
            allNotes.push('第 ' + (i + 1) + ' 章（' + (c.title || '') + '）：校对返回偏短或为空（' + nt.length + ' / ' + cur.length + ' 字），已保留原译文');
          }
          if(pr.notes.length){ pr.notes.forEach(nt => allNotes.push('第 ' + (i + 1) + ' 章（' + (c.title || '') + '）：' + nt.replace(/^- /, ''))); }
        } catch(e){
          toast('第 ' + (i + 1) + ' 章校对失败：' + (e && e.message ? e.message : '网络或接口错误'), 'e');
          break;
        }
        done++;
        bpSave({ proofDone: i });
      }
      if(done === total){
        // 全部完成：合并修订译文 + 统一报告
        TS_LAST_OUT = chs.map(x => {
          const raw = (x.text || '').trim();
          const b = (typeof extractTransText === 'function') ? extractTransText(raw) : null;
          return b || raw;
        }).filter(Boolean).join(NL + NL);
        const hint = $('#ts-outHint'); if(hint) hint.textContent = '逐章校对完成 · ' + total + ' 章 · 共 ' + allNotes.length + ' 条批注';
        const stat = $('#ts-runStat'); if(stat) stat.textContent = '✓';
        const bar = $('#ts-book-bar'); if(bar) bar.style.width = '100%';
        const act = $('#ts-actions'); if(act){ act.hidden = false; act.style.display = 'flex'; }
        const db = $('#ts-btn-docout'); if(db && f._epub) db.disabled = false;
        // 统一报告弹窗
        const report = '# 逐章校对报告' + NL + NL + '- 章节数：' + total + NL + '- 批注总数：' + allNotes.length + NL + NL + (allNotes.length ? '## 批注清单' + NL + allNotes.map(x => '- ' + x).join(NL) : '## 批注清单' + NL + '- 无（全部章节干净）');
        bpShowReport(report, allNotes.length);
        bpClear();
        if(typeof saveTask === 'function') saveTask();
        toast('逐章校对完成：' + allNotes.length + ' 条批注', 's');
      } else {
        toast('校对中断于第 ' + (done + 1) + ' 章，可再次点击继续', 'w');
      }
    } catch(e){
      toast('逐章校对出错：' + (e && e.message ? e.message : e), 'e');
    } finally {
      if(__bpOwn && typeof TS_RUNNING !== 'undefined') TS_RUNNING = false;
      const btn = $('#ts-btn-proof'); if(btn){ btn.disabled = false; }
    }
  }

  function bpShowReport(report, noteCount){
    try {
      if(typeof modal !== 'function') return;
      const btn = '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn sm" id="bp-copy">📋 复制报告</button>' +
        '<button class="btn sm gray" id="bp-close">关闭</button></div>';
      modal('🔍 逐章校对报告', '<pre style="white-space:pre-wrap;max-height:60vh;overflow:auto;font-size:13px">' + (report || '').replace(/</g, '&lt;') + '</pre>' + btn);
      const cp = document.getElementById('bp-copy');
      if(cp) cp.onclick = function(){
        const txt = report || '';
        if(navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(txt).then(function(){ toast('已复制报告', 's'); }, function(){ toast('复制失败', 'e'); }); }
        else { toast('复制失败：浏览器不支持', 'e'); }
      };
      const cl = document.getElementById('bp-close');
      if(cl) cl.onclick = function(){ if(typeof closeModal === 'function') closeModal(); };
    } catch(e){}
  }

  window.bookProofRun = bookProofRun;
  window.bpParse = bpParse;
  window.bpSys = bpSys;
})();
