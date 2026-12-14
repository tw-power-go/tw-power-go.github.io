// Power Go 台灣電夠嗎 — 民眾參與後端 V2（2026-12-15）
// V1 2026-12-13：電價投票、跳電回報
// V2 2026-12-15：加「這區適合哪種綠電」投票（每個訪客每區一票，可改）、節能媒合登記（家庭／企業／節能廠商）、自助刪除登記
// 公開讀：只回彙總，不回任何個人資料（聯絡方式只存在 Sheet）
// 公開寫：匿名、驗證格式、每日上限、同一訪客限制頻率、防公式注入；test:true 只驗證不寫入
var SHEET_ID = '1FkbTRyy4H7q-BEchC1lzp0lT1l7y3z0tkvY12__3m5A';
var COUNTIES = ['基隆市','臺北市','新北市','桃園市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣'];
var CHOICES = ['too','fair','cheap'];
var RENEW = ['solar','wind','geo','storage','save','none'];
var ROLES = ['home','biz','vendor'];
var NEEDS = ['ac','light','motor','solar','storage','audit','other'];
var CAP = {vote: 5000, outage: 2000, renew: 5000, lead: 300, leaddel: 200};
var GAP = {vote: 21600, outage: 1800, renew: 5, lead: 600, leaddel: 60};

function setup() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  ss.rename('Power Go 台灣電夠嗎 民眾參與資料');
  ss.setSpreadsheetTimeZone('Asia/Taipei');
  var tabs = {
    Votes: ['時間','題目','選擇','訪客id'],
    Outages: ['回報時間','縣市','區／里','停電開始','訪客id'],
    Renew: ['時間','鄉鎮代碼','選擇','訪客id'],
    Leads: ['時間','身分','縣市','鄉鎮代碼','需求','聯絡方式','稱呼','備註','訪客id','狀態'],
    Stats: ['日期','種類','筆數']
  };
  Object.keys(tabs).forEach(function (n) {
    var sh = ss.getSheetByName(n) || ss.insertSheet(n);
    sh.getRange(1, 1, 1, tabs[n].length).setValues([tabs[n]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  ss.getSheets().forEach(function (s) { if (!tabs[s.getName()]) ss.deleteSheet(s); });
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clean(s, n) { s = String(s || '').trim().slice(0, n); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function today() { return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd'); }
function normContact(s) { s = String(s || '').trim().toLowerCase(); return s.indexOf('@') > 0 ? s : s.replace(/[^0-9+]/g, ''); }

function bump(kind) {
  var sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName('Stats'), d = today(), n = sh.getLastRow();
  if (n > 1) { var last = sh.getRange(Math.max(2, n - 8), 1, Math.min(n - 1, 9), 3).getValues();
    for (var i = last.length - 1; i >= 0; i--) if (Utilities.formatDate(new Date(last[i][0]), 'Asia/Taipei', 'yyyy-MM-dd') === d && last[i][1] === kind) {
      sh.getRange(Math.max(2, n - 8) + i, 3).setValue(last[i][2] + 1); return; } }
  sh.appendRow([d, kind, 1]);
}

function summary() {
  var c = CacheService.getScriptCache(), hit = c.get('summary');
  if (hit) return JSON.parse(hit);
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var v = {too: 0, fair: 0, cheap: 0};
  var vs = ss.getSheetByName('Votes'), vn = vs.getLastRow() - 1;
  if (vn > 0) vs.getRange(2, 3, vn, 1).getValues().forEach(function (r) { if (v[r[0]] !== undefined) v[r[0]]++; });
  var o = {}, os = ss.getSheetByName('Outages'), on = os.getLastRow() - 1, since = Date.now() - 864e5;
  if (on > 0) os.getRange(Math.max(2, on - 3000 + 2), 1, Math.min(on, 3000), 4).getValues().forEach(function (r) {
    var t = new Date(r[0]).getTime();
    if (t < since) return;
    var k = r[1];
    if (!o[k]) o[k] = {n: 0, last: 0, areas: {}};
    o[k].n++; o[k].last = Math.max(o[k].last, t);
    if (r[2]) o[k].areas[String(r[2]).replace(/^'/, '')] = 1;
  });
  Object.keys(o).forEach(function (k) { o[k].areas = Object.keys(o[k].areas).slice(0, 8); });
  // 綠電投票：同一訪客同一區只算最後一票
  var rn = {}, rs = ss.getSheetByName('Renew'), rc = rs ? rs.getLastRow() - 1 : 0, last = {};
  if (rc > 0) rs.getRange(2, 2, rc, 3).getValues().forEach(function (r) { last[r[2] + '|' + r[0]] = [String(r[0]), r[1]]; });
  Object.keys(last).forEach(function (k) { var t = last[k][0], ch = last[k][1];
    if (!rn[t]) rn[t] = {}; rn[t][ch] = (rn[t][ch] || 0) + 1; });
  var ld = {home: 0, biz: 0, vendor: 0}, ls = ss.getSheetByName('Leads'), lc = ls ? ls.getLastRow() - 1 : 0;
  if (lc > 0) ls.getRange(2, 2, lc, 9).getValues().forEach(function (r) { if (r[8] !== 'deleted' && ld[r[0]] !== undefined) ld[r[0]]++; });
  var res = {votes: v, outages: o, renew: rn, leads: ld, at: Date.now()};
  c.put('summary', JSON.stringify(res), 30);
  return res;
}

function doGet(e) {
  try { return out({ok: true, data: summary()}); }
  catch (err) { return out({ok: false, error: 'server'}); }
}

function doPost(e) {
  var p;
  try { p = JSON.parse(e.postData.contents); } catch (err) { return out({ok: false, error: 'json'}); }
  if (p.hp) return out({ok: true});
  var vid = clean(p.vid, 40);
  if (!/^[a-z0-9]{8,40}$/i.test(vid)) return out({ok: false, error: 'vid'});
  var row, tab, kind = p.type;
  if (kind === 'vote') {
    if (CHOICES.indexOf(p.choice) < 0) return out({ok: false, error: 'choice'});
    row = [new Date(), 'price', p.choice, vid]; tab = 'Votes';
  } else if (kind === 'outage') {
    if (COUNTIES.indexOf(p.county) < 0) return out({ok: false, error: 'county'});
    var start = new Date(p.start), now = Date.now();
    if (isNaN(start) || start.getTime() > now + 6e5 || start.getTime() < now - 864e5) return out({ok: false, error: 'time'});
    row = [new Date(), p.county, clean(p.area, 20), start, vid]; tab = 'Outages';
  } else if (kind === 'renew') {
    if (!/^\d{8}$/.test(String(p.town))) return out({ok: false, error: 'town'});
    if (RENEW.indexOf(p.choice) < 0) return out({ok: false, error: 'choice'});
    row = [new Date(), "'" + p.town, p.choice, vid]; tab = 'Renew';
  } else if (kind === 'lead') {
    if (ROLES.indexOf(p.role) < 0) return out({ok: false, error: 'role'});
    if (COUNTIES.indexOf(p.county) < 0) return out({ok: false, error: 'county'});
    if (p.town && !/^\d{8}$/.test(String(p.town))) return out({ok: false, error: 'town'});
    var needs = (Array.isArray(p.needs) ? p.needs : []).filter(function (x) { return NEEDS.indexOf(x) >= 0; });
    if (!needs.length) return out({ok: false, error: 'needs'});
    var ct = normContact(p.contact);
    if (!(/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(ct) || /^\+?\d{8,15}$/.test(ct))) return out({ok: false, error: 'contact'});
    if (p.agree !== true) return out({ok: false, error: 'agree'});
    row = [new Date(), p.role, p.county, p.town ? "'" + p.town : '', needs.join(','), clean(ct, 120), clean(p.name, 30), clean(p.note, 200), vid, 'new']; tab = 'Leads';
  } else if (kind === 'leaddel') {
    var dc = normContact(p.contact);
    if (dc.length < 6) return out({ok: false, error: 'contact'});
    row = null; tab = 'Leads';
  } else return out({ok: false, error: 'type'});
  if (p.test) return out({ok: true, test: true});

  var c = CacheService.getScriptCache();
  var rk = 'r_' + kind + '_' + vid + (kind === 'renew' ? '_' + p.town : '');
  if (c.get(rk)) return out({ok: false, error: 'again'});
  var dk = 'd_' + kind + '_' + today(), dn = +c.get(dk) || 0;
  if (dn >= CAP[kind]) return out({ok: false, error: 'cap'});

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out({ok: false, error: 'busy'});
  var removed = 0;
  try {
    var ss = SpreadsheetApp.openById(SHEET_ID);
    if (kind === 'vote') {
      var vs = ss.getSheetByName('Votes'), n = vs.getLastRow() - 1;
      if (n > 0 && vs.getRange(2, 4, n, 1).createTextFinder(vid).matchEntireCell(true).findNext()) {
        c.put(rk, '1', 21600); return out({ok: false, error: 'voted'});
      }
    }
    if (kind === 'leaddel') {
      var sh = ss.getSheetByName('Leads'), m = sh.getLastRow() - 1;
      if (m > 0) {
        var cs = sh.getRange(2, 6, m, 1).getValues();
        for (var i = 0; i < m; i++) if (normContact(String(cs[i][0]).replace(/^'/, '')) === dc) {
          sh.getRange(i + 2, 6, 1, 3).setValues([['(deleted)', '', '']]); sh.getRange(i + 2, 10).setValue('deleted'); removed++;
        }
      }
    } else {
      ss.getSheetByName(tab).appendRow(row);
    }
    c.put(dk, String(dn + 1), 90000);
    c.put(rk, '1', GAP[kind]);
    c.remove('summary');
    bump(kind);
  } finally { lock.releaseLock(); }
  return out({ok: true, removed: removed, data: summary()});
}
