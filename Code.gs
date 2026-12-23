// วางใน Apps Script ที่ผูกกับ Google Sheet (ส่วนขยาย > Apps Script)
const RANK = { instructor: 1, staff: 2, head: 3, admin: 4 };
const HEAD = ['username', 'salt', 'hash', 'name', 'role', 'status', 'courses'];

// รันครั้งเดียว: แก้รหัสแอดมินก่อนรัน แล้วลบรหัสออกจากโค้ดหลังรันเสร็จ
function setup() {
  const ADMIN_PASSWORD = 'ChangeMe-1234';
  const ss = SpreadsheetApp.getActive();
  const users = ss.getSheetByName('Users') || ss.insertSheet('Users');
  if (users.getLastRow() === 0) {
    users.appendRow(HEAD);
    const salt = Utilities.getUuid();
    users.appendRow(['admin', salt, hash_(ADMIN_PASSWORD, salt), 'ผู้ดูแลระบบ', 'admin', 'active', '']);
  }
  const c = ss.getSheetByName('Courses') || ss.insertSheet('Courses');
  if (c.getLastRow() === 0) c.appendRow(['id', 'title', 'docId']);
  DriveApp.getRootFolder(); // ขอสิทธิ์อ่าน Google Doc
  UrlFetchApp.getRequest('https://docs.google.com');
}

function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents);
    if (q.action === 'login') return out_(login_(q));
    if (q.action === 'register') return out_(locked_(() => register_(q)));
    const me = auth_(q.token);
    if (q.action === 'courses') return out_({ me: pub_(me), courses: myCourses_(me) });
    if (q.action === 'view') return out_(view_(me, q.id));
    if (q.action === 'users') return out_(list_(me));
    if (q.action === 'update') return out_(locked_(() => update_(me, q)));
    throw new Error('ไม่รู้จักคำสั่ง');
  } catch (err) {
    return out_({ error: err.message });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function locked_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { lock.releaseLock(); }
}
function hash_(pw, salt) {
  let v = salt + pw;
  for (let i = 0; i < 500; i++) {
    v = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, v + salt, Utilities.Charset.UTF_8));
  }
  return v;
}
function rows_(name) {
  const [head, ...data] = SpreadsheetApp.getActive().getSheetByName(name).getDataRange().getValues();
  return data.map((r, i) => Object.assign({ row: i + 2 }, ...head.map((h, j) => ({ [h]: String(r[j]) }))));
}
const find_ = u => rows_('Users').find(x => x.username === u);
const pub_ = u => ({ username: u.username, name: u.name, role: u.role, status: u.status, courses: u.courses });

function login_(q) {
  const name = String(q.username).toLowerCase();
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('fail:' + name) || 0);
  if (fails >= 5) throw new Error('ลองผิดหลายครั้ง กรุณารอ 15 นาที');
  const u = find_(name);
  if (!u || hash_(String(q.password), u.salt) !== u.hash) {
    cache.put('fail:' + name, String(fails + 1), 900);
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }
  if (u.status !== 'active') throw new Error(u.status === 'pending' ? 'บัญชีรอการอนุมัติ' : 'บัญชีถูกระงับ');
  const token = Utilities.getUuid();
  cache.put('token:' + token, name, 21600);
  return { token };
}

function auth_(token) {
  const name = CacheService.getScriptCache().get('token:' + token);
  const u = name && find_(name);
  if (!u || u.status !== 'active') throw new Error('กรุณาเข้าสู่ระบบใหม่');
  return u;
}

function register_(q) {
  const username = String(q.username).toLowerCase();
  if (!/^[a-z][a-z0-9_.]{3,19}$/.test(username)) throw new Error('ชื่อผู้ใช้: อังกฤษหรือตัวเลข 4-20 ตัว ขึ้นต้นด้วยตัวอักษร');
  if (String(q.password).length < 8) throw new Error('รหัสผ่านอย่างน้อย 8 ตัว');
  if (!['instructor', 'staff', 'head'].includes(q.role)) throw new Error('ตำแหน่งไม่ถูกต้อง');
  if (find_(username)) throw new Error('ชื่อผู้ใช้นี้ถูกใช้แล้ว');
  const name = String(q.name).trim().replace(/^[=+\-@]+/, '').slice(0, 80);
  if (!name) throw new Error('กรุณากรอกชื่อ');
  const salt = Utilities.getUuid();
  SpreadsheetApp.getActive().getSheetByName('Users')
    .appendRow([username, salt, hash_(String(q.password), salt), name, q.role, 'pending', '']);
  return { ok: true };
}

function myCourses_(me) {
  const allowed = me.courses.split(',');
  return rows_('Courses')
    .filter(c => c.id && (RANK[me.role] >= 2 || allowed.includes(c.id)))
    .map(c => ({ id: c.id, title: c.title }));
}

function view_(me, id) {
  if (!myCourses_(me).some(c => c.id === id)) throw new Error('ไม่มีสิทธิ์ดูหลักสูตรนี้');
  const docId = rows_('Courses').find(c => c.id === id).docId;
  const res = UrlFetchApp.fetch(
    'https://docs.google.com/feeds/download/documents/export/Export?exportFormat=html&id=' + encodeURIComponent(docId),
    { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
  return { html: res.getContentText() };
}

// จัดการได้เฉพาะคนที่ตำแหน่งต่ำกว่า (ตำแหน่งเดียวกันไม่ได้)
const canManage_ = (me, u) => RANK[me.role] >= 2 && RANK[me.role] > RANK[u.role];

function list_(me) {
  if (RANK[me.role] < 2) throw new Error('ไม่มีสิทธิ์');
  return {
    users: rows_('Users').filter(u => canManage_(me, u)).map(pub_),
    courses: rows_('Courses').filter(c => c.id).map(c => ({ id: c.id, title: c.title }))
  };
}

function update_(me, q) {
  const u = find_(q.username);
  if (!u || !canManage_(me, u)) throw new Error('ไม่มีสิทธิ์จัดการผู้ใช้นี้');
  if (!RANK[q.role] || RANK[q.role] >= RANK[me.role]) throw new Error('กำหนดตำแหน่งนี้ไม่ได้');
  if (!['active', 'pending', 'disabled'].includes(q.status)) throw new Error('สถานะไม่ถูกต้อง');
  const ids = rows_('Courses').map(c => c.id);
  const courses = (q.courses || []).filter(id => ids.includes(id)).join(',');
  SpreadsheetApp.getActive().getSheetByName('Users')
    .getRange(u.row, 5, 1, 3).setValues([[q.role, q.status, courses]]);
  return { ok: true };
}
