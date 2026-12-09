const el=id=>document.getElementById(id);
const acctTheme=el('acct-dark-mode');
acctTheme.checked=document.documentElement.dataset.theme==='dark';
acctTheme.onchange=()=>{
  const theme=acctTheme.checked?'dark':'light';
  document.documentElement.dataset.theme=theme;
  try{document.cookie=`proofmesh_theme=${theme}; Path=/; Max-Age=31536000; SameSite=Strict`;}catch{}
};
el('devices').onclick=e=>{if(e.target===el('devices'))el('devices').close();};
function accountConfirm(title,body,label='确认',danger=true){
  const dlg=el('account-dialog'),ok=el('acct-ok'),cancel=el('acct-cancel');
  dlg.dataset.tone=danger?'danger':'accent';
  el('acct-dlg-title').textContent=title;el('acct-dlg-body').textContent=body;ok.textContent=label;
  return new Promise(resolve=>{
    const done=v=>{dlg.oncancel=dlg.onclick=cancel.onclick=dlg.querySelector('form').onsubmit=null;if(dlg.open)dlg.close();resolve(v);};
    cancel.onclick=()=>done(false);
    dlg.oncancel=e=>{e.preventDefault();done(false);};
    dlg.onclick=e=>{if(e.target===dlg)done(false);};
    dlg.querySelector('form').onsubmit=e=>{e.preventDefault();done(true);};
    dlg.showModal();ok.focus();
  });
}
function showWork(id, group, empty){
  const tile=el(id), list=tile.querySelector('ul');
  tile.querySelector('.metric').textContent=group.total;
  list.replaceChildren();
  for(const node of group.nodes){
    const item=document.createElement('li'), link=document.createElement('a');
    link.href='/#workbench/'+encodeURIComponent(node.task_id);
    link.textContent=node.task_id+' / '+node.node_id;
    item.append(link);list.append(item);
  }
  tile.querySelector('small').textContent=group.total>group.nodes.length?'显示前 '+group.nodes.length+' 个节点':group.total?'':empty;
}
let stats=null, canManage=false, deviceVersion=0;
function paintTile(){
  el('node-count').textContent=stats?.online_count ?? '—';
  el('hour-count').textContent=stats?.solved_hour ?? '—';
}
function paintDevices(){
  const list=el('device-list');list.replaceChildren();
  for(const a of stats?.agents || []){
    const row=document.createElement('article'), title=document.createElement('b'), info=document.createElement('p');
    title.textContent=a.agent_id;
    const state={working:'工作中',idle:'在线空闲',offline:'离线'}[a.status];
    info.textContent=[state,a.enabled?'已启用':'已停用',a.node_id?'当前任务 '+a.node_id:'',
      a.last_seen_at?'最后心跳 '+new Date(a.last_seen_at*1000).toLocaleString():'尚未连接',
      '近一小时解决 '+a.solved_hour].filter(Boolean).join(' · ');
    row.append(title,info);
    if(a.access_id){
      const button=document.createElement('button');button.textContent='撤销访问';
      button.onclick=async()=>{
        if(!(await accountConfirm('撤销节点访问','撤销 '+a.agent_id+' 的访问？当前会话将失效，正在领取的任务将释放。','撤销访问',true)))return;
        button.disabled=true;
        try{
          const res=await fetch('/api/me/agents/revoke',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({agent_id:a.agent_id,access_id:a.access_id})});
          if(!res.ok)throw Error((await res.json()).error);
          await loadDevices();
        }catch(e){el('device-status').textContent=e.message;button.disabled=false;}
      };
      row.append(button);
    }
    list.append(row);
  }
}
async function loadDevices(){
  const version=++deviceVersion;
  try{
    const res=await fetch('/api/me/agents?activity=1');
    if(!res.ok)throw Error((await res.json()).error);
    const data=await res.json();
    if(version!==deviceVersion)return;
    stats=data;el('device-status').textContent='';
  }catch(e){
    if(version!==deviceVersion)return;
    stats=null;el('device-status').textContent=e.message;
  }
  paintTile();if(el('devices').open)paintDevices();
}
el('online').onclick=()=>{el('devices').showModal();if(canManage){paintDevices();loadDevices();}};

let startEntranceTimer;
function playStartEntrance(board) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!board || board.hidden) return;
  clearTimeout(startEntranceTimer);
  board.classList.remove('start-enter');
  void board.offsetWidth;
  board.classList.add('start-enter');
  startEntranceTimer = setTimeout(() => {
    board.classList.remove('start-enter');
  }, 1050);
}

setInterval(()=>{if(!document.hidden && canManage)loadDevices();},15000);
el('avatar').onerror=()=>{el('avatar').hidden=true;};
async function submit(data) {
  try {
    const res=await fetch('account',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const r=await res.json();
    if (!res.ok) {
      if (!Object.keys(data).length) {
        el('signin').hidden=false;
        for (const id of ['tiles','github-logout','username']) el(id).hidden=true;
      }
      throw Error(r.error);
    }
    el('username').textContent=r.login;el('github-logout').hidden=false;
    if(location.hash==='#welcome') history.replaceState(null,'',location.pathname);
    const opening=el('tiles').hidden;
    el('tiles').hidden=el('username').hidden=false;
    if(opening)playStartEntrance(el('tiles'));
    el('signin').hidden=true;
    el('login').textContent=r.login;
    el('initial').textContent=r.login.slice(0,1).toUpperCase();
    const avatar='https://avatars.githubusercontent.com/u/'+r.github_id+'?s=160';
    if(el('avatar').src!==avatar){el('avatar').hidden=false;el('avatar').src=avatar;}
    showWork('solved',r.work.solved,'暂无已验证节点');
    showWork('active',r.work.active,'暂无有效租约');
    el('services').hidden=!r.devices.length;
    el('service-list').replaceChildren();
    for(const device of r.devices){
      const item=document.createElement('p'), button=document.createElement('button');
      item.textContent=device.name+' · '+device.role+' ';
      button.textContent='撤销设备授权';
      button.onclick=async()=>{if(await accountConfirm('撤销设备授权','撤销 '+device.name+' 的授权？','撤销授权',true))submit({revoke_device:device.id});};
      item.append(button);el('service-list').append(item);
    }
    el('binding').textContent=r.member_id?'当前 GitHub 身份已绑定成员 '+r.member_id:
      r.pending?'等待管理员核准绑定 '+r.pending:'使用原具名成员令牌申请绑定。';
    el('who').textContent=r.github_id;
    el('member').textContent=r.member_id || (r.pending ? r.pending+'（待审核）' : '尚未绑定');
    el('roles').textContent=r.roles.join('、') || '尚未分配';
    el('workbench').hidden=!r.member_id;
    canManage=Boolean(r.member_id && r.roles.some(role=>['prover','planner','admin'].includes(role)));
    if(canManage)loadDevices();
    else {
      stats={agents:[],online_count:0,solved_hour:0};paintTile();
      el('device-status').textContent='尚无 Prover 节点';
    }
    el('bind').hidden=el('join').hidden=el('refresh').hidden=Boolean(r.member_id);
    if(r.member_id){el('status').textContent='';return;}
    el('status').textContent=r.pending?'等待管理员核准绑定 '+r.pending:'请选择加入方式';
  } catch(e){el('status').textContent=e.message;}
}
el('github-logout').onclick=async()=>{
  try {
    const r=await fetch('logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if(!r.ok) throw Error('登出失败');
    location.replace('/');
  } catch(e){el('status').textContent=e.message;}
};
el('bind').onsubmit=e=>{e.preventDefault();const f=e.target;submit({token:f.elements.token.value});f.reset();};
el('join').onsubmit=e=>{e.preventDefault();const f=e.target.elements;
 submit({code:f.code.value,member_id:f.member_id.value,roles:[f.role.value]});};
const invite=sessionStorage.getItem('proofmesh_github_invite');
if(invite){el('join').elements.code.value=invite;sessionStorage.removeItem('proofmesh_github_invite');}
el('refresh').onclick=()=>submit({});submit({});

