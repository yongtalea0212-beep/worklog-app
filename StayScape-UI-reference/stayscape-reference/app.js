const icons = window.STAYSCAPE_ICONS;
const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];
const icon = (name) => `<i data-icon="${name}" aria-hidden="true"><svg viewBox="0 0 24 24">${icons[name] || icons.sparkles}</svg></i>`;
function hydrateIcons(root = document) { $$('i[data-icon]:not(:has(svg))', root).forEach(el => { el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[el.dataset.icon] || icons.sparkles}</svg>`; el.setAttribute('aria-hidden', 'true'); }); }
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
const dateKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const today = dateKey();
const STORAGE_KEY = 'stayscape-workspace-v1';
const initialCategories = [
  {id:'graphic',name:'Graphic Design',emoji:'',icon:'paintbrush',color:'#8B6CEF'},
  {id:'video',name:'Video & Motion',emoji:'',icon:'clapperboard',color:'#4CAECB'},
  {id:'photo',name:'Photography',emoji:'',icon:'camera',color:'#E5AD65'},
  {id:'marketing',name:'Marketing',emoji:'',icon:'megaphone',color:'#DA87AE'},
  {id:'ai',name:'AI Content',emoji:'',icon:'bot',color:'#9C87D1'},
];
function relativeDate(days) { const date = new Date(); date.setDate(date.getDate() + days); return dateKey(date); }
const initialTasks = [
  {id:'sample-1',title:'ออกแบบ Key visual แคมเปญใหม่',category:'graphic',hours:3.5,date:today,done:false,notes:'วางคอนเซปต์และจัดองค์ประกอบภาพหลักสำหรับแคมเปญ StayScape',created:8},
  {id:'sample-2',title:'ตัดต่อวิดีโอแนะนำ StayScape',category:'video',hours:4,date:today,done:false,notes:'วิดีโอแนะนำฟีเจอร์บันทึกงาน ความยาวประมาณ 30 วินาที',created:7},
  {id:'sample-3',title:'ถ่ายภาพสินค้า Collection ใหม่',category:'photo',hours:3,date:relativeDate(1),done:false,notes:'ถ่ายภาพสินค้าและจัดเตรียมอุปกรณ์สำหรับสตูดิโอ',created:6},
  {id:'sample-4',title:'ออกแบบโพสต์ Social media',category:'graphic',hours:2,date:today,done:true,notes:'จัดทำภาพสำหรับ Instagram และ Facebook',created:5},
  {id:'sample-5',title:'วางแผนคอนเทนต์ประจำเดือน',category:'marketing',hours:2.5,date:relativeDate(-1),done:true,notes:'สรุปหัวข้อคอนเทนต์และกำหนดวันเผยแพร่',created:4},
  {id:'sample-6',title:'ปรับสีวิดีโอ Brand story',category:'video',hours:4,date:relativeDate(-2),done:true,notes:'ปรับโทนสีวิดีโอให้สอดคล้องกับแบรนด์',created:3},
  {id:'sample-7',title:'สร้างภาพคอนเซปต์ด้วย AI',category:'ai',hours:2.5,date:relativeDate(-3),done:true,notes:'สร้างภาพสำหรับนำเสนอแนวคิดและทิศทางงาน',created:2},
  {id:'sample-8',title:'ออกแบบ Presentation สำหรับลูกค้า',category:'graphic',hours:3,date:relativeDate(-4),done:true,notes:'ออกแบบสไลด์สรุปแคมเปญและแนวคิดการทำงาน',created:1},
];
let state = {categories:initialCategories,tasks:initialTasks,profile:{name:'คุณพูน'},...loadState()};
let activeFilter = 'all';
let oldestFirst = false;
let currentView = 'dashboard';
let fullQuery = '', fullCategory = 'all', fullStatus = 'all';
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let toastTimer;
let focusBeforeDialog;
let storageAvailable = true;
const mascotPoses = [
  {file:'mascot-wave', label:'โบกมือทักทาย'},
  {file:'mascot-plan', label:'ชี้รายการงานบนคลิปบอร์ด'},
  {file:'mascot-celebrate', label:'กระโดดฉลอง'},
  {file:'mascot-phone', label:'ถือโทรศัพท์และทำมือโอเค'},
];
let poseIndex = 0;

function switchMascot() {
  poseIndex = (poseIndex + 1) % mascotPoses.length;
  const pose = mascotPoses[poseIndex];
  const image = $('#hero-mascot');
  image.src = `assets/${pose.file}.webp`;
  image.alt = `มาสคอต StayScape ${pose.label}`;
  $('#pose-status').textContent = `ท่าที่ ${poseIndex+1} จาก ${mascotPoses.length} · ${pose.label}`;
}
function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || !Array.isArray(saved.tasks) || !Array.isArray(saved.categories)) return {};
    const categories = saved.categories.filter(c => c && typeof c.id === 'string' && typeof c.name === 'string' && /^#[0-9a-f]{6}$/i.test(c.color) && typeof c.emoji === 'string');
    const tasks = saved.tasks.filter(t => t && typeof t.id === 'string' && typeof t.title === 'string' && Number.isFinite(t.hours) && t.hours >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && categories.some(c => c.id === t.category));
    return {categories,tasks,profile:{name: typeof saved.profile?.name === 'string' ? saved.profile.name : 'คุณพูน'}};
  } catch { return {}; }
}
function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { storageAvailable = false; toast('เบราว์เซอร์ไม่อนุญาตให้บันทึก ข้อมูลจะอยู่เฉพาะหน้านี้'); }
  render();
}
function toast(message) {
  const el = $('#toast');
  el.innerHTML = `${icon('check-circle')}<span>${escapeHTML(message)}</span>`;
  el.classList.add('visible');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('visible'), 3800);
}
function categoryOf(id) { return state.categories.find(c => c.id === id) || {id:'',name:'ไม่มีหมวดหมู่',emoji:'',icon:'folder',color:'#9A8CA9'}; }
function categoryIcon(category) {
  if(category.icon && icons[category.icon]) return category.icon;
  return ({graphic:'paintbrush',video:'clapperboard',photo:'camera',marketing:'megaphone',ai:'bot'})[category.id] || 'folder';
}
function categoryStyle(category) { return `--category-color:${category.color};--category-soft:${category.color}12`; }
function shortDate(value) {
  if (value === today) return 'วันนี้';
  if (value === relativeDate(1)) return 'พรุ่งนี้';
  if (value === relativeDate(-1)) return 'เมื่อวาน';
  return new Date(`${value}T12:00:00`).toLocaleDateString('th-TH', {day:'numeric',month:'short'});
}
function monthTasks() { const month = today.slice(0,7); return state.tasks.filter(task => task.date.startsWith(month)); }
function overviewTasks() { return $('#overview-period')?.value === 'all' ? state.tasks : monthTasks(); }
function stats(tasks = monthTasks()) {
  const count = tasks.length, done = tasks.filter(t => t.done).length;
  const hours = tasks.reduce((sum,t) => sum+t.hours,0);
  return {count,done,hours,completion: count ? Math.round(done/count*100) : 0,average:count ? hours/count : 0};
}
function formatNumber(num) { return Number(num.toFixed(1)).toLocaleString('en-US', {maximumFractionDigits:1}); }
function taskRow(task) {
  const category = categoryOf(task.category);
  return `<article class="task-row ${task.done?'is-done':''}" style="${categoryStyle(category)}"><button class="task-checkbox ${task.done?'done':''}" data-toggle-task="${escapeHTML(task.id)}" aria-label="${task.done?'ทำเครื่องหมายว่ายังไม่เสร็จ':'ทำเครื่องหมายว่าเสร็จแล้ว'}: ${escapeHTML(task.title)}" aria-pressed="${task.done}">${task.done?icon('check'):''}</button><div class="task-name-cell"><span class="task-category-icon" aria-hidden="true">${icon(categoryIcon(category))}</span><div class="task-info"><button class="task-title" data-edit-task="${escapeHTML(task.id)}">${escapeHTML(task.title)}</button><div class="task-meta">${escapeHTML(category.name)}</div></div></div><span class="status-pill ${task.done?'done':''}">${icon(task.done?'check-circle':'clock')}${task.done?'เสร็จแล้ว':'กำลังทำ'}</span><span class="task-hours">${formatNumber(task.hours)} <small>ชม.</small></span><span class="task-date">${shortDate(task.date)}</span><button class="task-overflow" data-edit-task="${escapeHTML(task.id)}" aria-label="แก้ไขงาน ${escapeHTML(task.title)}">${icon('more')}</button></article>`;
}
function emptyState(title, message, type = 'check-square') { return `<div class="empty-state">${icon(type)}<h3>${escapeHTML(title)}</h3><p>${escapeHTML(message)}</p></div>`; }
function renderStats() {
  const data = stats(overviewTasks());
  $('#stat-tasks').textContent = data.count;
  $('#stat-hours').textContent = formatNumber(data.hours);
  $('#stat-completion').textContent = data.completion;
  $('#stat-average').textContent = formatNumber(data.average);
  $('#stat-done-caption').textContent = `เสร็จแล้ว ${data.done} งาน`;
  $('#completion-progress').style.width = `${data.completion}%`;
  $('#completion-caption').textContent = `สำเร็จ ${data.done} จาก ${data.count} งาน`;
  $('#hours-task-count').textContent = `รวมจาก ${data.count} งานที่บันทึก`;
  $('#nav-task-count').textContent = state.tasks.length;
  $('#recent-count').textContent = state.tasks.length;
  $('#tab-all-count').textContent = state.tasks.length;
  $('#tab-pending-count').textContent = state.tasks.filter(t=>!t.done).length;
  $('#tab-done-count').textContent = state.tasks.filter(t=>t.done).length;
}
function renderRecentTasks() {
  let tasks = [...state.tasks].filter(t => activeFilter === 'all' || (activeFilter === 'done' ? t.done : !t.done));
  tasks.sort((a,b)=>oldestFirst ? a.created-b.created : b.created-a.created);
  $('#recent-tasks').innerHTML = tasks.slice(0,5).map(taskRow).join('') || emptyState('โล่งแล้ว สบายใจได้', 'ยังไม่มีงานในสถานะนี้ เพิ่มงานใหม่ได้ทุกเมื่อ');
  $('#recent-results').textContent = `แสดง ${Math.min(5,tasks.length)} จาก ${tasks.length} งาน`;
  $$('.task-tab').forEach(tab => { const active = tab.dataset.filter === activeFilter; tab.classList.toggle('active',active); tab.setAttribute('aria-pressed',active); });
}
function renderCategorySummary(target = '#category-summary', tasks = overviewTasks()) {
  const root = $(target); if (!root) return;
  root.innerHTML = state.categories.map(category => {
    const count = tasks.filter(task=>task.category === category.id).length;
    return `<button class="category-summary-row" data-category-filter="${escapeHTML(category.id)}" style="${categoryStyle(category)}" aria-label="ดูงานหมวด ${escapeHTML(category.name)}"><span class="category-dot"></span><span class="category-name">${escapeHTML(category.name)}</span><span class="category-number">${count}</span></button>`;
  }).join('') || '<p class="form-hint" style="padding:10px 20px">เพิ่มหมวดหมู่แรกของคุณเพื่อเริ่มจัดระเบียบงาน</p>';
}
function chartData(period) {
  const now = new Date(), groups = [];
  if (period === 'month') {
    const lastDay = new Date(now.getFullYear(), now.getMonth()+1, 0).getDate();
    for(let week=0;week<Math.ceil(lastDay/7);week++) {
      const hours = monthTasks().filter(t => Math.floor((Number(t.date.slice(-2))-1)/7)===week).reduce((sum,t)=>sum+t.hours,0);
      const first = week*7+1, last = Math.min(first+6,lastDay);
      groups.push({label:`${first}–${last}`, hours, current:now.getDate()>=first && now.getDate()<=last});
    }
  } else {
    const monday = new Date(now); monday.setDate(now.getDate()-((now.getDay()+6)%7));
    ['จ.','อ.','พ.','พฤ.','ศ.','ส.','อา.'].forEach((label,i)=>{
      const day = new Date(monday);day.setDate(monday.getDate()+i); const key=dateKey(day);
      groups.push({label,hours:state.tasks.filter(t=>t.date===key).reduce((sum,t)=>sum+t.hours,0),current:key===today});
    });
  }
  return groups;
}
function renderChart(target = '#weekly-chart', period = $('#chart-period')?.value || 'week') {
  const root = $(target); if (!root) return;
  const data = chartData(period), maximum = Math.max(6,Math.ceil(Math.max(...data.map(d=>d.hours))/3)*3);
  const total = data.reduce((sum,d)=>sum+d.hours,0);
  const summary = target==='#weekly-chart' ? $('#chart-hours') : $('#report-chart-hours');
  if (summary) summary.innerHTML = `${formatNumber(total)} <small>ชั่วโมง</small>`;
  root.setAttribute('aria-label',data.map(d=>`${d.label} ${formatNumber(d.hours)} ชั่วโมง`).join(', '));
  const width=Math.max(260,root.clientWidth||600),height=root.clientHeight||175;
  const left=28,right=13,top=14,bottom=height-25;
  const points=data.map((d,i)=>({x:left+(width-left-right)*i/(data.length-1),y:bottom-(d.hours/maximum)*(bottom-top)}));
  let line=`M${points[0].x},${points[0].y}`;
  for(let i=1;i<points.length;i++){
    const previous=points[i-1],point=points[i],middle=(previous.x+point.x)/2;
    line+=` C${middle},${previous.y} ${middle},${point.y} ${point.x},${point.y}`;
  }
  const gradientId=target==='#weekly-chart'?'work-chart-fill':'report-chart-fill';
  const grid=[0,1,2,3].map(n=>{const y=bottom-(bottom-top)*n/3;return `<line class="grid-line" x1="${left}" x2="${width-right}" y1="${y}" y2="${y}"/><text x="${left-10}" y="${y+3}" text-anchor="end">${formatNumber(maximum*n/3)}</text>`;}).join('');
  const labels=data.map((d,i)=>`<text x="${points[i].x}" y="${height-5}" text-anchor="${i===0?'start':i===data.length-1?'end':'middle'}">${d.label}</text>`).join('');
  root.innerHTML=`<svg class="line-chart" viewBox="0 0 ${width} ${height}" aria-hidden="true"><defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#437dfa" stop-opacity=".25"/><stop offset="100%" stop-color="#437dfa" stop-opacity=".01"/></linearGradient></defs>${grid}<path d="${line} L${points.at(-1).x},${bottom} L${left},${bottom} Z" fill="url(#${gradientId})"/><path class="data-line" d="${line}"/>${points.map((p,i)=>`<circle class="data-dot" cx="${p.x}" cy="${p.y}" r="${data[i].current?3.8:2.5}"><title>${data[i].label}: ${formatNumber(data[i].hours)} ชั่วโมง</title></circle>`).join('')}${labels}</svg>`;
}
function renderDonut() {
  const tasks=overviewTasks();let progress=0;
  const segments=state.categories.map(category=>{
    const count=tasks.filter(t=>t.category===category.id).length;
    if(!count)return '';
    const start=progress;progress+=count/tasks.length*100;
    return `#fff ${start}% ${start+.5}%,${category.color} ${start+.5}% ${progress-.5}%,#fff ${progress-.5}% ${progress}%`;
  }).filter(Boolean);
  $('#category-donut').style.setProperty('--donut-fill',segments.length?`conic-gradient(${segments.join(',')})`:'#eeeaf5');
  $('#donut-total').textContent=tasks.length;
  $('#category-donut').setAttribute('aria-label',state.categories.map(c=>`${c.name} ${tasks.filter(t=>t.category===c.id).length} งาน`).join(', '));
}
function renderFocus() {
  const todaysTasks = state.tasks.filter(task => task.date === today);
  const hasToday = todaysTasks.length > 0;
  const scope = hasToday ? todaysTasks : state.tasks;
  const tasks = scope.filter(task => !task.done).sort((a,b) => b.created-a.created);
  const finished = scope.length - tasks.length;
  $('#focus-heading').textContent = hasToday ? 'โฟกัสวันนี้' : 'งานที่กำลังทำ';
  $('#focus-date').textContent = hasToday ? `เหลืออีก ${tasks.length} งานวันนี้` : `${tasks.length} งานในพื้นที่ทำงาน`;
  const progressLabel = hasToday ? 'ความคืบหน้าวันนี้' : 'ความคืบหน้าทั้งหมด';
  $('#progress-label').textContent = progressLabel;
  $('#daily-complete').textContent = `${finished} / ${scope.length} งาน`;
  $('#daily-progress').value = scope.length ? finished / scope.length * 100 : 0;
  $('#daily-progress').setAttribute('aria-label',progressLabel);
  $('.daily-progress').hidden = scope.length === 0;
  if (!tasks.length) {
    const title = finished ? 'ทำครบทุกงานแล้ว' : 'ยังไม่มีงานในพื้นที่นี้';
    const hint = finished ? 'เปิดปฏิทินเพื่อวางแผนงานถัดไป' : 'กดเพิ่มงานเพื่อเริ่มบันทึก';
    $('#today-focus').innerHTML = emptyState(title, hint, 'circle-check-big');
    return;
  }
  $('#today-focus').innerHTML=tasks.slice(0,3).map(task=>`<div class="focus-row"><button class="task-checkbox" data-toggle-task="${escapeHTML(task.id)}" aria-label="ทำเครื่องหมายว่าเสร็จแล้ว: ${escapeHTML(task.title)}"></button><div class="focus-copy"><button class="focus-task-title" data-edit-task="${escapeHTML(task.id)}"><strong>${escapeHTML(task.title)}</strong></button><small>${icon(categoryIcon(categoryOf(task.category)))}${escapeHTML(categoryOf(task.category).name)}</small></div><span class="focus-hours">${formatNumber(task.hours)} ชม.</span></div>`).join('');
}
function renderProfile() {
  $('.user-profile>span:nth-child(2)').innerHTML = `${escapeHTML(state.profile.name)}<small>Personal account</small>`;
  $$('.avatar').forEach(avatar => { avatar.textContent = state.profile.name.replace(/^คุณ/,'').charAt(0).toUpperCase() || 'S'; });
  $('#welcome-name').textContent = state.profile.name;
  const month = stats();
  const summary = month.count ? month : stats(state.tasks);
  const period = month.count ? 'เดือนนี้บันทึกแล้ว' : 'บันทึกไว้ทั้งหมด';
  $('#welcome-summary').innerHTML = summary.count
    ? `${period} <strong>${summary.count} งาน</strong> รวม <strong>${formatNumber(summary.hours)} ชั่วโมง</strong>`
    : 'เริ่มบันทึกงานแรกในพื้นที่ของคุณ';
  $('#storage-label').textContent = storageAvailable ? 'บันทึกบนอุปกรณ์นี้' : 'บันทึกชั่วคราวในหน้านี้';
}
function render() {
  renderStats(); renderRecentTasks(); renderCategorySummary(); renderChart(); renderProfile(); renderDonut();renderFocus();
  if(currentView==='tasks') renderAllTasks();
  if(currentView==='calendar') renderCalendar();
  if(currentView==='reports') renderReports();
  if(currentView==='hub') renderHub();
  hydrateIcons();
}
function openDialog(content) {
  const dialog=$('#app-dialog');
  const alreadyOpen = dialog.open;
  if(!alreadyOpen) focusBeforeDialog=document.activeElement;
  $('#dialog-content').innerHTML=content; hydrateIcons(dialog);
  dialog.setAttribute('aria-labelledby','dialog-title');
  if(!alreadyOpen) dialog.showModal();
  requestAnimationFrame(()=>{ const autofocus=$('[autofocus]',dialog); if(autofocus) autofocus.focus(); else $('.dialog-close',dialog)?.focus(); });
}
function dialogHeader(title, subtitle='') { return `<div class="dialog-header"><div><h2 id="dialog-title">${escapeHTML(title)}</h2>${subtitle?`<p>${escapeHTML(subtitle)}</p>`:''}</div><button class="icon-button dialog-close" data-close-dialog aria-label="ปิดหน้าต่าง">${icon('x')}</button></div>`; }
function closeDialog() { $('#app-dialog').close(); }
function categoryOptions(selected) { return state.categories.map(category=>`<option value="${escapeHTML(category.id)}" ${category.id===selected?'selected':''}>${escapeHTML(category.name)}</option>`).join(''); }
function openTask(id=null, defaults={}) {
  const existing=state.tasks.find(t=>t.id===id);
  const task=existing||{title:'',category:state.categories[0]?.id,hours:'',date:today,notes:'',done:false,...defaults};
  if(!state.categories.length){openCategories();toast('เพิ่มหมวดหมู่ก่อนเริ่มบันทึกงาน');return;}
  openDialog(`${dialogHeader(existing?'แก้ไขงานของคุณ':'บันทึกงานใหม่','เก็บทุกรายละเอียด ให้คุณโฟกัสกับสิ่งสำคัญ')}<form id="task-form"><div class="dialog-body"><div class="form-group"><label class="form-label" for="task-title">ชื่องาน <span aria-hidden="true">*</span></label><input class="field" id="task-title" name="title" placeholder="วันนี้คุณกำลังทำอะไรอยู่?" value="${escapeHTML(task.title)}" maxlength="140" required autofocus></div><div class="form-grid"><div class="form-group"><label class="form-label" for="task-category">หมวดหมู่</label><select class="field" name="category" id="task-category" required>${categoryOptions(task.category)}</select></div><div class="form-group"><label class="form-label" for="task-hours">เวลาทำงาน (ชั่วโมง)</label><input class="field" type="number" id="task-hours" name="hours" placeholder="เช่น 2.5" value="${escapeHTML(task.hours)}" step="0.25" min="0.25" max="24" required></div></div><div class="form-grid"><div class="form-group"><label class="form-label" for="task-date">วันที่ทำงาน</label><input class="field" type="date" id="task-date" name="date" value="${escapeHTML(task.date)}" required></div><div class="form-group"><label class="form-label" for="task-status">สถานะ</label><select class="field" id="task-status" name="status"><option value="pending" ${!task.done?'selected':''}>กำลังทำ</option><option value="done" ${task.done?'selected':''}>เสร็จแล้ว</option></select></div></div><div class="form-group" style="margin-bottom:0"><label class="form-label" for="task-notes">รายละเอียดเพิ่มเติม</label><textarea class="field" id="task-notes" name="notes" placeholder="บันทึกไอเดีย หรือรายละเอียดที่อยากเก็บไว้" rows="3" maxlength="2000">${escapeHTML(task.notes)}</textarea></div></div><div class="dialog-footer">${existing?`<button type="button" class="button danger-button" id="delete-task">${icon('trash')}ลบงาน</button>`:''}<button type="button" class="button secondary-button" data-close-dialog>ยกเลิก</button><button class="button primary" type="submit">${icon('check')}บันทึกงาน</button></div></form>`);
  $('#task-form').addEventListener('submit',event=>{
    event.preventDefault(); const data=new FormData(event.target), title=String(data.get('title')).trim();
    if(!title){$('#task-title').setCustomValidity('กรุณาระบุชื่องาน');$('#task-title').reportValidity();return;}
    const values={title,category:String(data.get('category')),hours:Number(data.get('hours')),date:String(data.get('date')),done:data.get('status')==='done',notes:String(data.get('notes')).trim()};
    if(existing) Object.assign(existing,values); else state.tasks.unshift({id:uid(),...values,created:Date.now()});
    saveState();closeDialog();toast(existing?'แก้ไขงานเรียบร้อยแล้ว':'บันทึกงานเรียบร้อยแล้ว');
  });
  $('#task-title').addEventListener('input',event=>event.target.setCustomValidity(''));
  $('#delete-task')?.addEventListener('click',()=>confirmDeleteTask(existing));
}
function confirmDeleteTask(task) {
  openDialog(`${dialogHeader('ลบงานนี้?','งานที่ลบแล้วจะไม่อยู่ในรายงานของคุณ')}<div class="dialog-body"><p style="font-size:14px;color:#a088b2">${escapeHTML(task.title)}</p></div><div class="dialog-footer"><button class="button secondary-button" id="back-to-task">เก็บงานไว้</button><button class="button danger-button" id="confirm-delete-task">${icon('trash')}ลบงาน</button></div>`);
  $('#back-to-task').onclick=()=>openTask(task.id);
  $('#confirm-delete-task').onclick=()=>{state.tasks=state.tasks.filter(t=>t.id!==task.id);saveState();closeDialog();toast('ลบงานเรียบร้อยแล้ว');};
}
const categoryIconChoices = {folder:'โฟลเดอร์',paintbrush:'งานออกแบบ',clapperboard:'วิดีโอ',camera:'ภาพถ่าย',megaphone:'การตลาด',bot:'เทคโนโลยี','briefcase-business':'ธุรกิจ','pen-tool':'วาดภาพ','file-text':'เอกสาร',tag:'แท็ก'};
function categoryIconOptions(selected) { return Object.entries(categoryIconChoices).map(([name,label])=>`<option value="${name}" ${selected===name?'selected':''}>${label}</option>`).join(''); }
function openCategories(editId=null, adding=false) {
  const edit=state.categories.find(c=>c.id===editId);
  const formVisible=edit||adding;
  openDialog(`${dialogHeader('จัดการหมวดหมู่',`${state.categories.length} หมวดหมู่ เพื่อให้งานของคุณเป็นระเบียบ`)}<div class="dialog-body">${formVisible?`<form class="category-form" id="category-form"><div class="form-group"><label class="form-label" for="category-name">ชื่อหมวดหมู่</label><input class="field" id="category-name" name="name" value="${escapeHTML(edit?.name||'')}" placeholder="เช่น งานออกแบบ" maxlength="40" required autofocus></div><div class="form-grid"><div class="form-group"><label class="form-label" for="category-icon">ไอคอน</label><select class="field" id="category-icon" name="icon">${categoryIconOptions(edit?categoryIcon(edit):'folder')}</select></div><div class="form-group"><label class="form-label" for="category-color">สีประจำหมวดหมู่</label><input class="color-field" type="color" id="category-color" name="color" value="${edit?.color||'#8B6CEF'}"></div></div><button type="submit" class="button primary" style="width:100%;font-size:13px">${icon('check')}${edit?'บันทึกการแก้ไข':'เพิ่มหมวดหมู่'}</button></form>`:''}<div class="category-editor-list">${state.categories.map(c=>`<div class="category-editor-row" style="${categoryStyle(c)}"><span class="category-editor-emoji">${icon(categoryIcon(c))}</span><div class="category-editor-name"><strong>${escapeHTML(c.name)}</strong><small>${state.tasks.filter(t=>t.category===c.id).length} งาน · ${c.color}</small></div><button class="small-button" data-edit-category="${escapeHTML(c.id)}">แก้ไข</button><button class="small-button danger" data-delete-category="${escapeHTML(c.id)}" aria-label="ลบหมวดหมู่ ${escapeHTML(c.name)}">ลบ</button></div>`).join('')}</div></div><div class="dialog-footer"><button class="button secondary-button" data-close-dialog>เสร็จสิ้น</button><button class="button primary" id="add-category">${icon('plus')}เพิ่มหมวดหมู่</button></div>`);
  $('#add-category').onclick=()=>openCategories(null,true);
  $$('[data-edit-category]').forEach(button=>button.onclick=()=>openCategories(button.dataset.editCategory));
  $$('[data-delete-category]').forEach(button=>button.onclick=()=>confirmDeleteCategory(button.dataset.deleteCategory));
  $('#category-form')?.addEventListener('submit',event=>{
    event.preventDefault();const data=new FormData(event.target), name=String(data.get('name')).trim(), chosenIcon=String(data.get('icon'));
    if(!name||!icons[chosenIcon]){toast('กรุณาระบุชื่อหมวดหมู่และเลือกไอคอน');return;}
    if(state.categories.some(c=>c.id!==editId&&c.name.toLocaleLowerCase()===name.toLocaleLowerCase())){toast('มีหมวดหมู่ชื่อนี้อยู่แล้ว');return;}
    const values={name,emoji:edit?.emoji||'',icon:chosenIcon,color:String(data.get('color'))};
    if(edit) Object.assign(edit,values);else state.categories.push({id:uid(),...values});
    saveState();openCategories();toast(edit?'แก้ไขหมวดหมู่แล้ว':'เพิ่มหมวดหมู่ใหม่แล้ว');
  });
}
function confirmDeleteCategory(id) {
  const category=categoryOf(id), tasks=state.tasks.filter(t=>t.category===id), others=state.categories.filter(c=>c.id!==id);
  if(tasks.length&&!others.length){toast('เพิ่มหมวดหมู่อื่นเพื่อย้ายงานก่อนลบหมวดหมู่นี้');return;}
  openDialog(`${dialogHeader('ลบหมวดหมู่',category.name)}<div class="dialog-body"><p style="font-size:14px;color:#9c82af">${tasks.length?`มี ${tasks.length} งานในหมวดนี้ เลือกหมวดหมู่ที่จะย้ายงานไป`:'หมวดหมู่นี้ยังไม่มีงาน คุณสามารถลบได้เลย'}</p>${tasks.length?`<div class="form-group" style="margin-top:16px"><label class="form-label" for="move-category">ย้ายงานไปที่</label><select class="field" id="move-category">${others.map(c=>`<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join('')}</select></div>`:''}</div><div class="dialog-footer"><button class="button secondary-button" id="keep-category">ยกเลิก</button><button class="button danger-button" id="confirm-delete-category">${icon('trash')}${tasks.length?'ย้ายงานและลบ':'ลบหมวดหมู่'}</button></div>`);
  $('#keep-category').onclick=()=>openCategories();
  $('#confirm-delete-category').onclick=()=>{if(tasks.length){const target=$('#move-category').value;tasks.forEach(t=>t.category=target);}state.categories=others;if(fullCategory===id)fullCategory='all';saveState();openCategories();toast('ลบหมวดหมู่แล้ว งานของคุณยังอยู่ครบ');};
}
const viewNames = {
  dashboard: ['ภาพรวม', '', 'ภาพรวม'],
  tasks: ['งานทั้งหมด', 'ค้นหาและจัดการงานที่บันทึกไว้', 'งานทั้งหมด'],
  calendar: ['ปฏิทินงาน', 'เลือกวันที่เพื่อเพิ่มงาน หรือเลือกงานเพื่อแก้ไข', 'ปฏิทิน'],
  reports: ['รายงานการทำงาน', '', 'รายงาน'],
  hub: ['Workspace Hub', '', 'Hub'],
};
function navigate() {
  const requested=location.hash.slice(1)||'dashboard';currentView=viewNames[requested]?requested:'dashboard';
  const [title,subtitle,crumb]=viewNames[currentView];
  $('#page-title').textContent=title;$('#page-subtitle').textContent=subtitle;$('#breadcrumb-current').textContent=crumb;
  $('#page-heading').hidden = !['tasks','calendar'].includes(currentView);
  document.body.dataset.page = currentView;
  document.title = `${title} · StayScape`;
  $('#dashboard-view').hidden=currentView!=='dashboard';$('#secondary-view').hidden=currentView==='dashboard';
  $$('[data-view]').forEach(link=>{link.classList.toggle('active',link.dataset.view===currentView);if(link.dataset.view===currentView)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});
  if(currentView==='tasks')renderAllTasks(true);if(currentView==='calendar')renderCalendar();if(currentView==='reports')renderReports();if(currentView==='hub')renderHub();
  closeSidebar();hydrateIcons();
  window.scrollTo(0,0);
  if(currentView==='dashboard')requestAnimationFrame(()=>renderChart());
}
function renderHub() {
  const groups=[
    {title:'จัดการงาน',icon:'briefcase-business',items:[
      {name:'งานทั้งหมด',description:'สร้างและจัดการงาน เปลี่ยนสถานะ และบันทึกเวลาทำงาน',icon:'check-square',tone:'violet',href:'tasks',meta:`${state.tasks.length} งานในเวิร์กสเปซ`},
      {name:'ปฏิทินงาน',description:'เห็นภาพรวมแต่ละวัน และเพิ่มงานจากวันที่ที่ต้องการ',icon:'calendar',tone:'blue',href:'calendar',meta:'รายเดือน · ดูรายละเอียดงาน'},
      {name:'หมวดหมู่งาน',description:'จัดกลุ่มงานด้วยสีและไอคอน เพื่อค้นหาและวิเคราะห์ได้ง่าย',icon:'folder',tone:'amber',action:'categories',meta:`${state.categories.length} หมวดหมู่`},
      {name:'บันทึกงานด่วน',description:'แยกชื่องาน ชั่วโมง และวันที่จากข้อความ แล้วตรวจสอบก่อนบันทึก',icon:'square-pen',tone:'violet',action:'quick-capture',meta:'Text capture · บนเบราว์เซอร์'},
    ]},
    {title:'ข้อมูลและรายงาน',icon:'chart',items:[
      {name:'รายงานการทำงาน',description:'วิเคราะห์เวลาทำงาน ความสำเร็จ และสัดส่วนงานตามหมวดหมู่',icon:'chart',tone:'blue',href:'reports',meta:'คำนวณจากงานที่บันทึก'},
      {name:'ส่งออกข้อมูล',description:'ดาวน์โหลดงานทั้งหมดเป็น CSV เพื่อสำรองหรือเปิดต่อใน Excel',icon:'download',tone:'green',action:'export',meta:'CSV · รองรับภาษาไทย'},
    ]},
    {title:'ตั้งค่าพื้นที่ทำงาน',icon:'settings',items:[
      {name:'โปรไฟล์ของคุณ',description:'ตั้งชื่อที่แสดงและดูรายละเอียดพื้นที่ทำงานส่วนตัว',icon:'user-round',tone:'violet',action:'profile',meta:'Personal account'},
    ]},
  ];
  const cards = groups.map(group => {
    const items = group.items.map(item => {
      const tag = item.href ? 'a' : 'button';
      const target = item.href ? `href="#${item.href}"` : `data-action="${item.action}"`;
      return `<${tag} class="hub-card" ${target}>
        <span class="hub-card-top"><span class="tool-icon ${item.tone}">${icon(item.icon)}</span></span>
        <strong>${item.name}</strong><p>${item.description}</p><small>${item.meta}</small>
      </${tag}>`;
    }).join('');
    return `<section class="hub-group"><h2>${icon(group.icon)}${group.title}</h2>
      <div class="hub-cards" data-count="${group.items.length}">${items}</div></section>`;
  }).join('');
  const totalTools = groups.reduce((count, group) => count + group.items.length, 0);
  $('#secondary-view').innerHTML = `<section class="section-cover hub-cover">
    <div class="cover-copy"><span class="cover-caption">${icon('grid-2x2-plus')}${totalTools} เครื่องมือ</span>
    <h1>Workspace Hub</h1><p>จัดการงาน ดูรายงาน และตั้งค่าพื้นที่ทำงานของคุณ</p></div>
    <img src="assets/mascot-plan.webp" alt="มาสคอต StayScape ชี้รายการงานบนคลิปบอร์ด"></section>${cards}`;
}
function renderAllTasks(rebuild=false) {
  if(rebuild||!$('#all-tasks')){
    $('#secondary-view').innerHTML=`<section class="panel"><div class="view-toolbar"><div class="input-wrap">${icon('search')}<input class="field" id="all-task-search" placeholder="ค้นหาชื่องาน หรือรายละเอียด..." aria-label="ค้นหางาน" value="${escapeHTML(fullQuery)}"></div><select class="field" id="all-category-filter" aria-label="กรองหมวดหมู่"><option value="all">ทุกหมวดหมู่</option>${categoryOptions(fullCategory)}</select><select class="field" id="all-status-filter" aria-label="กรองสถานะ"><option value="all">ทุกสถานะ</option><option value="pending">กำลังทำ</option><option value="done">เสร็จแล้ว</option></select></div><div id="all-tasks" class="full-task-list"></div><div id="task-result-count" class="view-results"></div></section>`;
    $('#all-category-filter').value=fullCategory;$('#all-status-filter').value=fullStatus;
    $('#all-task-search').oninput=event=>{fullQuery=event.target.value;renderAllTasks();};
    $('#all-category-filter').onchange=event=>{fullCategory=event.target.value;renderAllTasks();};
    $('#all-status-filter').onchange=event=>{fullStatus=event.target.value;renderAllTasks();};
  } else {
    const categorySelect=$('#all-category-filter');categorySelect.innerHTML=`<option value="all">ทุกหมวดหมู่</option>${categoryOptions(fullCategory)}`;categorySelect.value=fullCategory;
  }
  const query=fullQuery.toLocaleLowerCase().trim();
  const tasks=[...state.tasks].filter(t=>(fullCategory==='all'||t.category===fullCategory)&&(fullStatus==='all'||(fullStatus==='done'?t.done:!t.done))&&`${t.title} ${t.notes} ${categoryOf(t.category).name}`.toLocaleLowerCase().includes(query)).sort((a,b)=>b.created-a.created);
  $('#all-tasks').innerHTML=tasks.map(taskRow).join('')||emptyState('ยังไม่พบงานที่ค้นหา','ลองเปลี่ยนคำค้นหาหรือตัวกรอง แล้วค้นหาอีกครั้ง','search');
  $('#task-result-count').textContent=`แสดง ${tasks.length} จาก ${state.tasks.length} งาน · ข้อมูลบันทึกบนอุปกรณ์นี้`;
}
function renderCalendar() {
  const year=calendarMonth.getFullYear(),month=calendarMonth.getMonth();
  const start=new Date(year,month,1);start.setDate(start.getDate()-((start.getDay()+6)%7));
  const cells=[];
  for(let i=0;i<42;i++){
    const date=new Date(start);date.setDate(start.getDate()+i);const key=dateKey(date),tasks=state.tasks.filter(t=>t.date===key);
    cells.push(`<div class="calendar-cell ${date.getMonth()!==month?'other-month':''} ${key===today?'is-today':''}"><button class="calendar-day" data-calendar-add="${key}" aria-label="เพิ่มงานวันที่ ${date.toLocaleDateString('th-TH')}">${date.getDate()}</button>${tasks.slice(0,3).map(task=>`<button class="calendar-task" data-edit-task="${escapeHTML(task.id)}" style="${categoryStyle(categoryOf(task.category))}" title="${escapeHTML(task.title)}">${task.done?'✓ ':''}${escapeHTML(task.title)}</button>`).join('')}${tasks.length>3?`<button class="text-button" data-calendar-day="${key}" style="font-size:9px">อีก ${tasks.length-3} งาน</button>`:''}</div>`);
  }
  $('#secondary-view').innerHTML=`<section class="panel"><div class="calendar-heading"><h2>${calendarMonth.toLocaleDateString('th-TH',{month:'long',year:'numeric'})}</h2><div class="calendar-controls"><button class="icon-button" data-month-change="-1" aria-label="เดือนก่อนหน้า">${icon('chevron-left')}</button><button class="button" id="calendar-today">วันนี้</button><button class="icon-button" data-month-change="1" aria-label="เดือนถัดไป">${icon('chevron-right')}</button></div></div><div class="calendar-grid">${['จันทร์','อังคาร','พุธ','พฤหัส','ศุกร์','เสาร์','อาทิตย์'].map(d=>`<div class="calendar-weekday">${d}</div>`).join('')}${cells.join('')}</div></section>`;
  $('#calendar-today').onclick=()=>{calendarMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);renderCalendar();};
}
function renderReports() {
  const data=stats();
  const monthLabel = new Date().toLocaleDateString('th-TH', {month:'long', year:'numeric'});
  $('#secondary-view').innerHTML = `<section class="section-cover report-cover">
    <div class="cover-copy"><span class="cover-caption">${icon('calendar-days')}${monthLabel}</span>
    <h1>รายงานการทำงาน</h1><p>${data.count ? `สำเร็จแล้ว <strong>${data.done} จาก ${data.count} งาน</strong> · บันทึกเวลา <strong>${formatNumber(data.hours)} ชั่วโมง</strong>` : 'ยังไม่มีงานที่บันทึกในเดือนนี้'}</p></div>
    <img src="assets/mascot-celebrate.webp" alt="มาสคอต StayScape กระโดดฉลอง"></section>
    <div class="reports-grid"><section class="panel activity-panel">
      <div class="panel-heading"><h2>ชั่วโมงการทำงาน</h2></div>
      <div class="activity-summary"><strong id="report-chart-hours"></strong><span class="chart-legend"><b></b>เวลาที่บันทึก</span></div>
      <div id="report-weekly-chart" class="weekly-chart" role="img"></div></section>
      <section class="panel category-panel"><div class="panel-heading"><h2>งานแยกตามหมวดหมู่</h2></div><div id="report-categories"></div></section>
    </div><button class="button primary reports-download" data-action="export">${icon('download')}ส่งออกงานทั้งหมดเป็น CSV</button>`;
  renderChart('#report-weekly-chart','month');renderCategorySummary('#report-categories',monthTasks());hydrateIcons();
}
function openReport() {
  const data=stats();
  openDialog(`${dialogHeader('สรุปการทำงานของคุณ','ทุกงานที่คุณทำ มีความหมายเสมอ')}<div class="dialog-body"><div class="assistant-symbol">${icon('square-pen')}</div><div class="assistant-intro"><h3>เดือนนี้ คุณทำได้ดีมากแล้ว!</h3><p>สรุปจากข้อมูลที่คุณบันทึกไว้บนอุปกรณ์นี้</p></div><div class="capture-result"><h3>ภาพรวมเดือน${new Date().toLocaleDateString('th-TH',{month:'long'})}</h3><p>บันทึกงานทั้งหมด <strong>${data.count} งาน</strong><br>ทำสำเร็จแล้ว <strong>${data.done} งาน (${data.completion}%)</strong><br>เวลาทำงานรวม <strong>${formatNumber(data.hours)} ชั่วโมง</strong><br>เวลาเฉลี่ยต่องาน <strong>${formatNumber(data.average)} ชั่วโมง</strong></p></div><div class="info-box">${data.count-data.done?`ยังมีอีก ${data.count-data.done} งานในเดือนนี้ ลองเลือกโฟกัสทีละงาน แล้วให้เวลาตัวเองพักระหว่างวันนะครับ`:'งานของเดือนนี้เรียบร้อยแล้ว ให้รางวัลตัวเองด้วยการพักสักนิดนะครับ'}</div></div><div class="dialog-footer"><button class="button secondary-button" data-close-dialog>ปิด</button><button class="button primary" id="go-reports">${icon('chart')}ดูรายงานทั้งหมด</button></div>`);
  $('#go-reports').onclick=()=>{closeDialog();location.hash='reports';};
}
function parseCapture(text) {
  const hourMatch=text.match(/(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?|hours?|hrs?)/i);
  const minuteMatch=text.match(/(\d+)\s*(?:นาที|minutes?|mins?)/i);
  const hours=(hourMatch?Number(hourMatch[1]):0)+(minuteMatch?Number(minuteMatch[1])/60:0);
  let title=text.replace(/(\d+(?:\.\d+)?)\s*(?:ชั่วโมง|ชม\.?|hours?|hrs?)/gi,'').replace(/(\d+)\s*(?:นาที|minutes?|mins?)/gi,'').replace(/วันนี้|พรุ่งนี้|เมื่อวาน/g,'').replace(/\s+/g,' ').trim();
  if(!title)title=text.trim();
  const categoryName=/วิดีโอ|ตัดต่อ|video|motion/i.test(text)?'video':/ภาพสินค้า|ถ่ายภาพ|photo/i.test(text)?'photo':/คอนเทนต์|โฆษณา|แผน|marketing/i.test(text)?'marketing':/\bai\b|ปัญญาประดิษฐ์/i.test(text)?'ai':'graphic';
  const category=state.categories.find(c=>c.id===categoryName)||state.categories[0];
  return {title:title.slice(0,140),category:category?.id,hours:hours>0?Math.round(hours*4)/4:1,date:text.includes('พรุ่งนี้')?relativeDate(1):text.includes('เมื่อวาน')?relativeDate(-1):today,notes:'บันทึกจากแชตทดลอง',done:false};
}
function openCapture() {
  if(!state.categories.length){openCategories();toast('เพิ่มหมวดหมู่ก่อนเริ่มบันทึกงาน');return;}
  openDialog(`${dialogHeader('บันทึกงานด่วน')}
    <div class="dialog-body"><div class="capture-welcome">
      <div><h3>วันนี้ทำอะไรไปบ้าง?</h3><p>พิมพ์ชื่องาน เวลา และวันที่<br>แล้วตรวจรายละเอียดก่อนบันทึก</p></div>
      <img src="assets/mascot-phone.webp" alt="มาสคอต StayScape ถือโทรศัพท์"></div>
      <div class="assistant-examples">
        <button class="assistant-example" data-example="ออกแบบโปสเตอร์ 2 ชั่วโมง วันนี้">${icon('paintbrush')}ออกแบบโปสเตอร์ 2 ชั่วโมง</button>
        <button class="assistant-example" data-example="ตัดต่อวิดีโอ 3 ชั่วโมง พรุ่งนี้">${icon('clapperboard')}ตัดต่อวิดีโอ พรุ่งนี้</button></div>
      <form id="capture-form"><label class="form-label" for="capture-text">งานของคุณ</label>
        <textarea id="capture-text" class="field capture-input" placeholder="เช่น วันนี้ออกแบบโปสเตอร์ 2 ชั่วโมง" maxlength="500" required autofocus></textarea>
        <button class="button primary capture-submit" type="submit">${icon('square-pen')}จัดรายละเอียดงาน</button></form>
      <div id="capture-preview" aria-live="polite"></div></div>`);
  $$('[data-example]').forEach(button=>button.onclick=()=>{$('#capture-text').value=button.dataset.example;$('#capture-text').focus();});
  $('#capture-form').onsubmit=event=>{
    event.preventDefault();const text=$('#capture-text').value.trim();if(!text){toast('เล่าให้ฟังก่อนว่าวันนี้คุณทำอะไร');return;}
    const task=parseCapture(text);const category=categoryOf(task.category);
    $('#capture-preview').innerHTML=`<div class="capture-result"><h3>${escapeHTML(task.title)}</h3><p>${icon(categoryIcon(category))} ${escapeHTML(category.name)} · ${formatNumber(task.hours)} ชั่วโมง · ${shortDate(task.date)}</p><button class="button secondary-button" id="review-capture">${icon('edit')}ตรวจสอบและบันทึกงาน</button></div>`;
    $('#review-capture').onclick=()=>openTask(null,task);
  };
}
function exportCSV() {
  const safeCell=value=>{let text=String(value??'');if(/^[\s]*[=+@-]/.test(text))text="'"+text;return `"${text.replace(/"/g,'""')}"`;};
  const rows=[['ชื่องาน','หมวดหมู่','ชั่วโมง','วันที่','สถานะ','รายละเอียด'],...state.tasks.map(t=>[t.title,categoryOf(t.category).name,t.hours,t.date,t.done?'เสร็จแล้ว':'กำลังทำ',t.notes])];
  const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(safeCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`StayScape-${today}.csv`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('ดาวน์โหลดข้อมูลเรียบร้อย เปิดใน Excel ได้เลย');
}
function openSearch() {
  openDialog(`${dialogHeader('ค้นหางานของคุณ','ไอเดีย รายละเอียด หรือหมวดหมู่ ค้นหาได้ที่นี่')}<div class="dialog-body"><div class="input-wrap">${icon('search')}<input class="field" id="global-search" placeholder="พิมพ์สิ่งที่คุณกำลังมองหา..." aria-label="ค้นหางานทั้งหมด" autofocus></div><div id="global-search-results" class="search-results"></div></div>`);
  const search=()=>{const query=$('#global-search').value.toLocaleLowerCase().trim();const tasks=state.tasks.filter(t=>`${t.title} ${t.notes} ${categoryOf(t.category).name}`.toLocaleLowerCase().includes(query));$('#global-search-results').innerHTML=tasks.slice(0,10).map(t=>`<button class="search-result" data-edit-task="${escapeHTML(t.id)}"><span>${icon(categoryIcon(categoryOf(t.category)))}</span><span><strong>${escapeHTML(t.title)}</strong><small>${escapeHTML(categoryOf(t.category).name)} · ${shortDate(t.date)} · ${t.done?'เสร็จแล้ว':'กำลังทำ'}</small></span></button>`).join('')||emptyState('ยังไม่พบงานนี้','ลองใช้คำอื่น หรือเพิ่มงานใหม่ได้เลย','search');};
  $('#global-search').oninput=search;search();
}
function openProfile() {
  openDialog(`${dialogHeader('พื้นที่ของคุณ','จัดการข้อมูลส่วนตัวใน StayScape')}<form id="profile-form"><div class="dialog-body"><div class="profile-summary"><span class="avatar">${escapeHTML(state.profile.name.replace(/^คุณ/,'').charAt(0))}</span></div><div class="form-group"><label class="form-label" for="profile-name">ชื่อที่อยากให้เราเรียก</label><input class="field" id="profile-name" name="name" value="${escapeHTML(state.profile.name)}" maxlength="40" required autofocus></div><div class="info-box">${icon('shield-check')} พื้นที่นี้เป็นแอปตัวอย่าง ข้อมูลบันทึกไว้ในเบราว์เซอร์ของอุปกรณ์นี้ และยังไม่ได้ซิงก์ไปยังบริการภายนอก</div></div><div class="dialog-footer"><button class="button secondary-button" type="button" data-close-dialog>ปิด</button><button class="button primary" type="submit">บันทึกโปรไฟล์</button></div></form>`);
  $('#profile-form').onsubmit=event=>{event.preventDefault();const name=$('#profile-name').value.trim();if(!name){toast('กรุณาระบุชื่อ');return;}state.profile.name=name;saveState();closeDialog();toast('บันทึกโปรไฟล์แล้ว');};
}
const mobileMedia = window.matchMedia('(max-width:767px)');
function toggleSidebar() { const open=!$('#sidebar').classList.contains('open');$('#sidebar').classList.toggle('open',open);$('#sidebar-backdrop').classList.toggle('visible',open);$('#menu-button').setAttribute('aria-expanded',open);$('#sidebar').inert=mobileMedia.matches&&!open;if(open)$('.brand').focus(); }
function closeSidebar() { const hadFocus=$('#sidebar').contains(document.activeElement);$('#sidebar').classList.remove('open');$('#sidebar-backdrop').classList.remove('visible');$('#menu-button').setAttribute('aria-expanded','false');$('#sidebar').inert=mobileMedia.matches;if(hadFocus&&mobileMedia.matches)$('#menu-button').focus(); }
mobileMedia.addEventListener('change',()=>closeSidebar());
document.addEventListener('click',event=>{
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action){closeSidebar();({ 'add-task':()=>openTask(), categories:()=>openCategories(),assistant:openCapture,'quick-capture':openCapture,report:openReport,export:exportCSV,profile:openProfile }[action])?.();}
  if(event.target.closest('[data-close-dialog]'))closeDialog();
  const toggle=event.target.closest('[data-toggle-task]');
  if(toggle){const task=state.tasks.find(t=>t.id===toggle.dataset.toggleTask);if(task){task.done=!task.done;saveState();toast(task.done?'เปลี่ยนสถานะเป็นเสร็จแล้ว':'เปลี่ยนสถานะเป็นกำลังทำแล้ว');}}
  const edit=event.target.closest('[data-edit-task]');if(edit)openTask(edit.dataset.editTask);
  const filter=event.target.closest('[data-filter]');if(filter){activeFilter=filter.dataset.filter;renderRecentTasks();}
  const category=event.target.closest('[data-category-filter]');if(category){fullCategory=category.dataset.categoryFilter;fullQuery='';fullStatus='all';if(currentView==='tasks')renderAllTasks(true);else location.hash='tasks';}
  const month=event.target.closest('[data-month-change]');if(month){calendarMonth.setMonth(calendarMonth.getMonth()+Number(month.dataset.monthChange));renderCalendar();}
  const addOnDate=event.target.closest('[data-calendar-add]');if(addOnDate)openTask(null,{date:addOnDate.dataset.calendarAdd});
  const calendarDay=event.target.closest('[data-calendar-day]');if(calendarDay){const key=calendarDay.dataset.calendarDay;openDialog(`${dialogHeader('งานประจำวัน',new Date(key+'T12:00:00').toLocaleDateString('th-TH',{day:'numeric',month:'long',year:'numeric'}))}<div class="dialog-body">${state.tasks.filter(t=>t.date===key).map(taskRow).join('')}</div>`);}
});
$('#task-sort').onclick=()=>{oldestFirst=!oldestFirst;$('#task-sort').innerHTML=`${icon('list-filter')} ${oldestFirst?'เก่าสุด':'ล่าสุด'}`;renderRecentTasks();};
$('#chart-period').onchange=()=>renderChart();
$('#pose-switch').onclick=switchMascot;
$('.skip-link').onclick = event => { event.preventDefault(); $('#main').focus(); };
$('#search-trigger').onclick=openSearch;
$('#menu-button').onclick=toggleSidebar;$('#sidebar-backdrop').onclick=closeSidebar;
$('#overview-period').onchange=()=>{renderStats();renderCategorySummary();renderDonut();};
$('#workspace-info').onclick=openProfile;
$('#notifications').onclick=()=>{
  const remaining=state.tasks.filter(t=>!t.done&&t.date===today).length;
  openDialog(`${dialogHeader('สิ่งเล็ก ๆ ที่อยากบอกคุณ','อัปเดตจากพื้นที่ทำงานของคุณ')}<div class="dialog-body"><div class="notification-item">${icon('calendar')}<div><strong>${remaining?`วันนี้มี ${remaining} งานที่กำลังรอคุณอยู่`:'งานของวันนี้เรียบร้อยแล้ว'}</strong><p>${remaining?'ค่อย ๆ ทำทีละงาน คุณทำได้แน่นอน':'ให้เวลาตัวเองพักบ้างนะครับ'}</p></div></div><div class="notification-item">${icon('shield-check')}<div><strong>${storageAvailable?'ข้อมูลของคุณบันทึกบนอุปกรณ์นี้':'ข้อมูลอยู่ในหน้านี้ชั่วคราว'}</strong><p>ดาวน์โหลด CSV เก็บไว้ได้จากเมนูส่งออกข้อมูล</p></div></div></div>`);
};
$('#app-dialog').addEventListener('click',event=>{if(event.target===$('#app-dialog')){const rect=event.target.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)closeDialog();}});
$('#app-dialog').addEventListener('close',()=>{if(focusBeforeDialog?.isConnected)focusBeforeDialog.focus();else $('#main').focus({preventScroll:true});});
document.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();openSearch();}
  if(event.key==='Escape')closeSidebar();
  if(event.key==='Tab'&&mobileMedia.matches&&$('#sidebar').classList.contains('open')){
    const focusable=$$('a,button',$('#sidebar')).filter(el=>!el.disabled&&el.getClientRects().length);
    const first=focusable[0],last=focusable.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }
});
window.addEventListener('hashchange',navigate);
window.addEventListener('resize',()=>{renderChart();if(currentView==='reports')renderChart('#report-weekly-chart','month');});
window.addEventListener('storage',event=>{if(event.key===STORAGE_KEY&&event.newValue){state={...state,...loadState()};render();}});
$('#today-date').textContent=new Date().toLocaleDateString('th-TH',{day:'numeric',month:'long',year:'numeric'});
$('#hero-date').dateTime = today;
$('#hero-date').innerHTML = `${icon('calendar-days')}${new Date().toLocaleDateString('th-TH',{weekday:'long',day:'numeric',month:'long'})}`;
if (state.tasks.length && !monthTasks().length) $('#overview-period').value = 'all';
render();navigate();

