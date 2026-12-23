const ROLES = { instructor:'ครูฝึก', staff:'พนักงานจัดการหลักสูตร', head:'หัวหน้าพนักงานจัดการหลักสูตร', admin:'ผู้ดูแลระบบ', owner:'เจ้าของระบบ' };
const RANK = { instructor:1, staff:2, head:3, admin:4, owner:5 };
const STATUS = { pending:'รออนุมัติ', active:'อนุมัติแล้ว', disabled:'ระงับ' };
let token = sessionStorage.getItem('token'), me;

const app = document.getElementById('app'), msg = document.getElementById('msg');
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}
const btn = (text, onclick) => el('button', { type:'button', textContent:text, onclick });
const select = (map, value) => {
  const s = el('select', {}, ...Object.entries(map).map(([v, t]) => el('option', { value:v, textContent:t })));
  if (value) s.value = value;
  return s;
};

async function api(action, data = {}) {
  msg.textContent = 'กำลังโหลด…';
  try {
    const res = await fetch(API, { method:'POST', body: JSON.stringify({ action, token, ...data }) });
    const out = await res.json();
    if (out.error) throw new Error(out.error);
    msg.textContent = '';
    return out;
  } catch (e) {
    msg.textContent = e.message;
    if (e.message.includes('เข้าสู่ระบบใหม่')) logout();
    throw e;
  }
}

function logout() { token = null; sessionStorage.clear(); showLogin(); }

function showLogin() {
  const u = el('input', { placeholder:'ชื่อผู้ใช้', autocomplete:'username' });
  const p = el('input', { placeholder:'รหัสผ่าน', type:'password', autocomplete:'current-password' });
  const form = el('form', { className:'stack' }, u, p, el('button', { textContent:'เข้าสู่ระบบ' }), btn('สมัครลงทะเบียน', showRegister), btn('เข้าสู่ระบบเจ้าของระบบ (อีเมล)', showOwner));
  form.onsubmit = async e => {
    e.preventDefault();
    token = (await api('login', { username:u.value, password:p.value })).token;
    sessionStorage.setItem('token', token);
    showHome();
  };
  app.replaceChildren(form);
}

async function showOwner() {
  await api('otp');
  const c = el('input', { placeholder:'รหัส 6 หลักจากอีเมล', inputMode:'numeric', autocomplete:'one-time-code' });
  app.replaceChildren(el('div', { className:'stack owner' }, c,
    btn('ยืนยัน', async () => {
      token = (await api('ownerLogin', { code:c.value })).token;
      sessionStorage.setItem('token', token);
      showHome();
    }), btn('กลับ', showLogin)));
  msg.textContent = 'ส่งรหัสไปที่อีเมลเจ้าของระบบแล้ว';
}

function showRegister() {
  const n = el('input', { placeholder:'ยศ ชื่อ นามสกุล' });
  const u = el('input', { placeholder:'ชื่อผู้ใช้ (ภาษาอังกฤษ)' });
  const p = el('input', { placeholder:'รหัสผ่าน (8 ตัวขึ้นไป)', type:'password' });
  const { owner, ...choices } = ROLES;
  const r = select(choices, 'instructor');
  app.replaceChildren(el('div', { className:'stack' }, n, u, p, r,
    btn('ส่งคำขอลงทะเบียน', async () => {
      await api('register', { name:n.value, username:u.value, password:p.value, role:r.value });
      showLogin();
      msg.textContent = 'ส่งคำขอแล้ว กรุณารออนุมัติ';
    }), btn('กลับ', showLogin)));
}

async function showHome() {
  const data = await api('courses');
  me = data.me;
  const nav = el('p', {}, `${me.name} (${ROLES[me.role]}) `,
    btn('หลักสูตร', showHome), ' ', RANK[me.role] >= 2 ? btn('จัดการสิทธิ์', showUsers) : '', ' ', btn('ออกจากระบบ', logout));
  const list = data.courses.map(c => el('div', { className:'row' }, c.title + ' ', btn('เปิดดู', async () => {
    const { html } = await api('view', { id:c.id });
    const frame = el('iframe', { title:c.title, srcdoc:html });
    frame.setAttribute('sandbox', '');
    app.replaceChildren(nav, btn('กลับ', showHome), el('h2', { textContent:c.title }), frame);
  })));
  app.replaceChildren(nav, ...(list.length ? list : [el('p', { textContent:'ยังไม่มีหลักสูตรที่คุณได้รับสิทธิ์' })]));
}

async function showUsers() {
  const data = await api('users');
  const cards = data.users.map(u => {
    const lower = Object.fromEntries(Object.entries(ROLES).filter(([k]) => RANK[k] < RANK[me.role]));
    const role = select(lower, u.role), status = select(STATUS, u.status);
    const boxes = data.courses.map(c => el('input', { type:'checkbox', value:c.id, checked:u.courses.split(',').includes(c.id) }));
    return el('div', { className:'row' },
      el('b', { textContent:`${u.name} (${u.username})` }), el('br'), role, ' ', status, el('br'),
      ...boxes.map((b, i) => el('label', {}, b, ' ' + data.courses[i].title)), el('br'),
      btn('บันทึกสิทธิ์', async () => {
        await api('update', { username:u.username, role:role.value, status:status.value,
          courses:boxes.filter(b => b.checked).map(b => b.value) });
        msg.textContent = 'บันทึกแล้ว';
      }));
  });
  app.replaceChildren(btn('กลับ', showHome), ...cards);
}

token ? showHome() : showLogin();