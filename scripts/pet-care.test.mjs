import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';
import React from 'react';
import { render } from 'ink-testing-library';
import { GameState } from '../src/node/state.mjs';
import { ManualActions } from '../src/node/manual-actions.mjs';
import { buildPetView, petPlan } from '../src/node/pets.mjs';
import { ClientApp } from '../src/cli/ui.mjs';
import { displayWidth } from '../src/cli/ui-format.mjs';

const scores = { extAtk: 200, intAtk: 195, hp: 198, defense: 194 };
const conditions = { minQuality: '优秀', minRoot: 1, minAverage: 150, minPercent: { hp: 155 } };
function baby(id = 'p1', props = {}) {
  return {
    pet: { id, name: '小螳螂', species: 'mantis', sex: 'MALE', form: 'BABY', status: 'OWNED',
      level: 35, exp: 20, rootRank: 1, locked: false, appraised: true, breedingUsed: false,
      birthPercent: scores, skills: ['猛击','强身'], ...props },
    speciesName: '螳螂', nextExp: 100, skillCap: 2, quality: '完美', rebirthRange: [176, 200],
    aptitudeRef: { extAtk: 2000, intAtk: 1000, hp: 1500, defense: 1500 },
    percentages: { extAtk: 210, intAtk: 204.75, hp: 207.9, defense: 203.7 }, average: 206.59,
  };
}
function listing() {
  return { id:'advert', revision:3, ownerName:'同好', conditions:structuredClone(conditions),
    pet:{ ...baby('other').pet, sex:'FEMALE', quality:'杰出', speciesName:'螳螂',
      percentages:scores, average:196.75, name:'青叶' } };
}
function setup() {
  const state = new GameState();
  state.character.role = { id:42, level:66, mapId:5, currentExp:100, moneyCopper:1500 };
  state.character.maps = [{ id:5, mapType:1, name:'苏州', npcs:[{id:'npc_pet_keeper'}] }];
  state.character.bagItems = [
    { id:101, itemId:5025, count:20, isBound:false }, { id:102, itemId:5025, count:2, isBound:true },
    { id:103, itemId:980301, count:1 }, { id:104, itemId:8011, count:1 },
    { id:105, itemId:8012, count:1 }, { id:106, itemId:1111, count:1 },
  ];
  const raw = { capacity:10, reserved:0, breedingCages:1, pets:[baby()], boardedPets:[],
    autoPotion:true, potionThreshold:80, serverTime:100000,
    books:[{ itemId:8011, skill:'连击' },{ itemId:8012, skill:'猛击' }] };
  const sent = [];
  let reply = () => ({});
  const connection = { state:'online', send(type,payload) {
    assert.equal(type,'PET_COMMAND');
    sent.push(payload);
    const fields = reply(payload);
    raw.serverTime++;
    const packet = { type:'PET_RESPONSE', success:true, data:{ requestId:payload.requestId,
      action:payload.action, petId:payload.petId, state:structuredClone(raw), ...fields } };
    queueMicrotask(() => receive(packet));
  }};
  const manual = new ManualActions({ state, controller:{ busy:false, log(){} }, connection, timeout:500 });
  const receive = (packet) => { state.receive(packet); manual.receive(packet); };
  const refresh = () => {
    raw.serverTime++;
    receive({ type:'PET_RESPONSE', success:true, data:{ action:'list', state:structuredClone(raw) } });
  };
  refresh();
  const view = () => buildPetView({ state, manual });
  const args = (extra = {}) => ({ roleId:42, petId:'p1', confirmed:true,
    expectedPet:(view().pets[0] ?? view().boardedPets?.[0])?.stamp, ...extra });
  const plan = (name,extra) => petPlan(name, args(extra), state);
  const board = (status='WAITING') => {
    const pet = raw.pets.shift();
    raw.boardedPets.push(pet);
    pet.pet.status = status;
    raw.reserved += 1;
    if (status === 'WAITING') pet.listing = { revision:3, conditions };
    else pet.pair = { readyAt:raw.serverTime + 3600000, solo:true };
    return pet;
  };
  return { raw, state, view, args, manual, refresh, plan, sent, board, reply(fn){ reply = fn; } };
}

test('悟性预览按档位计算消耗、降级和资质，背包区分绑定堆栈且不暴露无关道具', () => {
  const f = setup();
  const v = f.view();
  assert.equal(v.pets[0].species,'螳螂');
  assert.deepEqual(v.materials.map(m=>m.id),[101,102,103,104,105]);
  assert.equal(v.materials[1].bound,true);
  assert.equal(v.materials[3].skill,'连击');
  const info = v.pets[0].insight;
  assert.equal(info.preview[0].success,4400);
  assert.equal(info.preview[0].failure,4200);
  for (const [rank,id,amount,fail] of [[0,5025,1,0],[2,5025,3,2],[3,5026,1,3],[5,5026,3,3],[6,5027,1,4],[8,5027,3,5]]) {
    f.raw.pets[0].pet.rootRank=rank;
    f.refresh();
    const p=f.view().pets[0].insight;
    assert.deepEqual([p.itemId,p.count,p.fail],[id,amount,fail]);
  }
  assert(!JSON.stringify(v).includes('1111'));
});
const chosen = (f,id) => ({ bagItemId:id, expectedMaterial:f.view().materials?.find(m=>m.id===id)?.stamp });
test('提升悟性、打书和还童只使用确认的材料，锁定允许打书但不能还童或放生', () => {
  const f=setup();
  const root=f.plan('raisePetRoot',chosen(f,102));
  assert.equal(root.payload?.action,'root');
  assert.equal(root.payload.bagItemId,102);
  const book=f.plan('learnPetSkill',chosen(f,104)).payload;
  assert.equal(book.action,'book');
  assert.equal(book.confirmOverwrite,true);
  assert.match(f.plan('learnPetSkill',chosen(f,105)).error,/已经|已学/);
  assert.match(f.plan('raisePetRoot',chosen(f,104)).error,/材料|根骨丹/);
  const reset=f.plan('rebirthPet',chosen(f,103)).payload;
  assert.equal(reset.action,'rebirth');
  assert.equal(reset.confirm,true);
  f.raw.pets[0].pet.locked=true;
  f.refresh();
  assert(f.plan('learnPetSkill',chosen(f,104)).payload);
  assert.match(f.plan('releasePet').error,/锁/);
  assert.match(f.plan('rebirthPet',chosen(f,103)).error,/锁/);
  f.raw.activePetId='p1'; f.raw.pets[0].pet.locked=false; f.refresh();
  assert.match(f.plan('releasePet').error,/收回/);
  assert.match(f.plan('rebirthPet',chosen(f,103)).error,/收回/);
});
test('拒绝背包过期、悟性封顶、材料不足、技能变化、错误角色以及不在苏州的消耗',async()=>{
  const f=setup();
  const root=f.args(chosen(f,102)), book=f.args(chosen(f,104));
  const refuse=async(name,args) => assert.equal((await f.manual.execute(name,args)).ok,false);
  await refuse('raisePetRoot',{...root,confirmed:false});
  await refuse('releasePet',{...root,roleId:3});
  f.state.character.bagItems[1].count=1;
  await refuse('raisePetRoot',root);
  await refuse('raisePetRoot',f.args(chosen(f,102)));
  f.raw.pets[0].pet.skills=['新技能']; f.refresh();
  await refuse('learnPetSkill',book);
  assert.equal(f.plan('learnPetSkill',chosen(f,104)).payload.confirmOverwrite,false);
  f.raw.pets[0].pet.rootRank=9; f.refresh();
  await refuse('raisePetRoot',f.args(chosen(f,101)));
  f.state.character.role.mapId=7;
  await refuse('rebirthPet',f.args(chosen(f,103)));
  await refuse('learnPetSkill',f.args(chosen(f,104)));
  assert.equal(f.sent.length,0);
});

test('鼠标可选技能材料，默认取消时点击确认能精确打书一次',async t=>{
  const f=setup();
  f.reply(()=>{f.raw.pets[0].pet.skills=['连击','强身'];});
  const ui=await terminal(t,f,100,30);
  await ui.click('c 养成管理');
  await ui.see(/提升悟性/);
  await ui.click('珍兽打书');
  await ui.click('Enter 选择');
  await ui.see(/连击/);
  await ui.click('Enter 珍兽打书');
  await ui.see(/选择确认/);
  assert.equal(f.sent.length,0);
  await ui.click('选择确认');
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].bagItemId,104);
});
test('取消后不会沿用其他角色的配对详情，登出及过期回包清空选择',async()=>{
  const f=setup();
  f.reply(()=>({listing:listing(),state:undefined}));
  assert((await f.manual.execute('petBreedingDetail',f.args({listingId:'advert'}))).ok);
  f.state.resetForLogin();
  assert.equal(f.state.petBreedingPreview,null);
  f.state.character.role={id:42,mapId:5};
  f.refresh();
  f.reply(()=>({listing:listing(),state:{serverTime:1,pets:[]}}));
  const reply=await f.manual.execute('petBreedingDetail',f.args({listingId:'advert'}));
  assert.equal(reply.ok,false);
  assert.equal(f.state.petBreedingPreview,null);
});
test('终端筛选、翻页只发大厅读取请求，图鉴不会自动联网',async t=>{
  const f=setup();
  f.reply(p=>({listings:[listing()],page:p.page,total:22,hasMore:p.page===1}));
  const ui=await terminal(t,f);
  await ui.press('c',down,down,down,down,down,enter);
  await ui.see(/变异2级/);
  await ui.press(back,back,'b',enter);
  await ui.see(/青叶/);
  await ui.press('n');
  await ui.see(/2页/);
  await ui.press('f',enter,down,enter,down,enter,down,enter,'f');
  await ui.see(/1页/);
  assert.deepEqual(f.sent.map(p=>p.action),['breedingList','breedingList','breedingList']);
  const payload=f.sent[2];
  assert.deepEqual([payload.page,payload.species,payload.sex,payload.minQuality,payload.onlyCompatible],
    [1,'mantis','MALE','普通',true]);
});
test('改名、永久放生和自动血药必须确认，血药阈值为 1 至 99，按角色保存', async()=>{
  const f=setup();
  assert(f.plan('renamePet',{name:' '}).error);
  assert(f.plan('renamePet',{name:'虎'.repeat(25)}).error);
  const prefs={expectedSettings:f.view().settingsStamp,enabled:false,threshold:73,petId:''};
  for(const threshold of [0,100,39.5,NaN]) assert(f.plan('setPetPotion',{...prefs,threshold}).error);
  assert(f.plan('releasePet',{confirmed:false}).error);
  f.reply(p=>{
    if(p.action==='settings'){f.raw.potionThreshold=p.threshold;f.raw.autoPotion=p.enabled;}
    if(p.action==='rename')f.raw.pets[0].pet.name=p.name;
    if(p.action==='release')f.raw.pets=[];
  });
  assert((await f.manual.execute('setPetPotion',f.args(prefs))).ok);
  assert(f.plan('setPetPotion',prefs).error);
  assert((await f.manual.execute('renamePet',f.args({name:' 新名 '}))).ok);
  assert.equal(f.view().pets[0].name,'新名');
  assert((await f.manual.execute('releasePet',f.args())).ok);
  assert.deepEqual(f.sent.map(p=>p.action),['settings','rename','release']);
  assert.equal(f.sent[2].confirm,true);
  assert.equal(f.view().pets.length,0);
});
test('只认可本次结果，不用缓存猜测已成功或重发，悟性失败如实反馈',async()=>{
  const f=setup();
  f.reply(()=>({petId:'other'}));
  assert.equal((await f.manual.execute('releasePet',f.args())).ok,false);
  f.reply(()=>({state:{...f.raw,serverTime:1,pets:[]}}));
  assert.equal((await f.manual.execute('releasePet',f.args())).ok,false);
  f.reply(()=>({}));
  assert.equal((await f.manual.execute('learnPetSkill',f.args(chosen(f,104)))).ok,false);
  assert.equal((await f.manual.execute('rebirthPet',f.args(chosen(f,103)))).ok,false);
  f.reply(()=>({message:'悟性提升失败'}));
  const result=await f.manual.execute('raisePetRoot',f.args(chosen(f,101)));
  assert.match(result.message,/失败/);
  assert.equal(f.sent.length,5);
});
test('成功回包展示新悟性、替换技能和还童结果',async()=>{
  const f=setup();
  f.reply(p=>{
    const pet=f.raw.pets[0].pet;
    if(p.action==='root')pet.rootRank++;
    if(p.action==='book')pet.skills=['连击','强身'];
    if(p.action==='rebirth')Object.assign(pet,{level:1,rootRank:0,exp:0,appraised:false,skills:['新生']});
  });
  const run=(name,id)=>f.manual.execute(name,f.args(chosen(f,id)));
  assert.match((await run('raisePetRoot',101)).message,/\+2/);
  assert.match((await run('learnPetSkill',104)).message,/连击/);
  const reset=await run('rebirthPet',103);
  assert.equal(reset.ok,true);
  assert.match(reset.message,/还童/);
  assert.equal(f.view().pets[0].quality,'未鉴定');
});

test('发布条件可设置品质、悟性与单项百分比，拒绝无效条件和满栏',async()=>{
  const f=setup();
  const name='publishPetBreeding';
  for(const fields of [{minRoot:10},{minAverage:79},{minAverage:144.333},{minQuality:'神话'},
    {minPercent:{mp:99}},{minPercent:{hp:230}}])
    assert(f.plan(name,{conditions:{...conditions,...fields}}).error);
  f.raw.marketPets=[{}]; f.raw.reserved=1; f.raw.capacity=3; f.refresh();
  assert.match(f.plan(name,{conditions}).error,/满|栏位/);
  f.raw.capacity=4; f.refresh();
  assert.equal(f.view().freeSlots,1);
  f.reply(()=>{f.board();});
  assert((await f.manual.execute(name,f.args({conditions}))).ok);
  const {requestId,...payload}=f.sent[0];
  assert.deepEqual(payload,{action:'publishBreeding',petId:'p1',conditions,revision:null});
  assert.equal(f.view().boardedPets[0].listing.revision,3);
  assert.equal(f.view().freeSlots,0);
});
test('我的繁殖在随身列表为空时可改条件、撤回，发布版本变化取消提交',async()=>{
  const f=setup();
  const entry=f.board(); f.refresh();
  const old=f.args({conditions});
  entry.listing.revision++;f.refresh();
  assert.equal((await f.manual.execute('updatePetBreeding',old)).ok,false);
  const changed={...conditions,minRoot:3};
  f.reply(p=>{
    if(p.action==='updateBreeding')entry.listing={conditions:p.conditions,revision:5};
    else {entry.pet.status='OWNED';f.raw.pets.push(f.raw.boardedPets.pop());}
  });
  assert((await f.manual.execute('updatePetBreeding',f.args({conditions:changed}))).ok);
  assert.equal(f.sent[0].revision,4);
  assert((await f.manual.execute('cancelPetBreeding',f.args())).ok);
  assert.deepEqual(f.sent.map(p=>p.action),['updateBreeding','cancel']);
});
test('珍兽笼单人繁殖和到期领取使用服务器时间，不自动配对或领取',async()=>{
  const f=setup();
  f.raw.breedingCages=0;f.refresh();
  assert.match(f.plan('soloPetBreeding').error,/珍兽笼/);
  f.raw.breedingCages=1;f.refresh();
  f.reply(p=>{
    if(p.action==='startSoloBreeding'){f.board('BREEDING');f.raw.breedingCages--;}
    if(p.action==='claim'){
      const entry=f.raw.boardedPets.pop(); entry.pet.status='OWNED'; entry.pet.breedingUsed=true;
      f.raw.pets.push(entry,baby('p2',{form:'SECOND'}));
    }
  });
  assert((await f.manual.execute('soloPetBreeding',f.args())).ok);
  assert.equal(f.sent[0].confirm,true);
  assert.match(f.plan('claimPetBreeding').error,/未到|还需/);
  assert(f.plan('cancelPetBreeding').error);
  f.raw.serverTime+=3600000;f.refresh();
  assert((await f.manual.execute('claimPetBreeding',f.args())).ok);
  assert.deepEqual(f.sent.map(p=>p.action),['startSoloBreeding','claim']);
  assert.equal(f.view().pets.length,2);
});
test('繁殖大厅分页与详情不要求附带随身列表，确认后仅使用已查看的发布与版本',async()=>{
  const f=setup(), ad=listing();
  const query={page:2,species:'mantis',sex:'FEMALE',minQuality:'杰出',onlyCompatible:true};
  f.reply(p=>{
    if(p.action==='breedingList')return {state:undefined,page:2,total:15,hasMore:false,listings:[ad]};
    if(p.action==='breedingDetail')return {state:undefined,listing:ad};
    if(p.action==='startBreeding'){const entry=f.board('BREEDING');entry.pair.solo=false;}
  });
  const duo=f.args({listingId:'advert',revision:3});
  assert(f.plan('startPetBreeding',duo).error);
  const hall=await f.manual.execute('petBreedingList',f.args(query));
  assert.equal(hall.ok,true);
  assert.equal(hall.data.listings[0].pet.name,'青叶');
  assert.equal(f.sent[0].onlyCompatible,true);
  assert.equal(f.sent[0].page,2);
  const info=await f.manual.execute('petBreedingDetail',f.args({listingId:'advert'}));
  assert.equal(info.data.listing.revision,3);
  assert.equal(info.data.listing.reason,'');
  assert(f.plan('startPetBreeding',{...duo,revision:2}).error);
  assert(f.plan('startPetBreeding',{...duo,listingId:'unknown'}).error);
  assert((await f.manual.execute('startPetBreeding',duo)).ok);
  assert.deepEqual(f.sent.map(p=>p.action),['breedingList','breedingDetail','startBreeding']);
  assert.equal(f.sent.at(-1).revision,3);
});
test('同种异性、最低品质、悟性、平均及单项资质、服务端限制必须同时满足',async()=>{
  const f=setup();
  for(const alter of [a=>a.pet.sex='MALE',a=>a.pet.species='turtle',a=>a.conditions.minRoot=4,
    a=>a.conditions.minAverage=210,a=>a.conditions.minPercent.defense=212,a=>a.compatible=false,
    a=>a.failures=['不合适'],a=>a.conditions.minQuality='未知']){
    const ad=listing();alter(ad);f.reply(()=>({listing:ad,state:undefined}));
    const result=await f.manual.execute('petBreedingDetail',f.args({listingId:'advert'}));
    assert(result.ok && result.data.listing.reason);
    assert(f.plan('startPetBreeding',{listingId:'advert',revision:3}).error);
  }
  assert(f.sent.every(p=>p.action==='breedingDetail'));
});
test('繁殖资格与出战、30级、鉴定和终生次数相关，无合格宝宝仍可浏览',async()=>{
  for(const fields of [{level:29},{form:'SECOND'},{breedingUsed:true},{appraised:false},{active:true}]){
    const f=setup();
    Object.assign(f.raw.pets[0].pet,fields);
    if(fields.active)f.raw.activePetId='p1';
    f.refresh();
    assert(f.plan('soloPetBreeding').error);
    assert(f.plan('publishPetBreeding',{conditions}).error);
    assert(f.plan('petBreedingList',{petId:'',page:1}).payload);
  }
});

async function terminal(t,f,columns=124,rows=36) {
  const actions=[];
  let receive;
  const mouse={subscribe(fn){receive=fn;return ()=>{receive=null;};}};
  const element=()=>React.createElement(ClientApp,{mouse,screen:'pets',roles:[{account:{id:'test',name:'模拟角色'},
    status:{role:{id:42},connection:{state:'online'}},models:{pets:f.view()}}],selectedRoleId:'test',columns,rows,
    onAction:async(_,body)=>{actions.push(body);return f.manual.execute(body.name,body.args);}});
  const ui=render(element());
  t.after(()=>{ui.unmount();ui.cleanup();});
  const screen=()=>stripVTControlCharacters(ui.lastFrame()||'');
  async function see(pattern){
    for(let i=0;i<50;i++){if(pattern.test(screen()))return;await wait(30);}
    assert.match(screen(),pattern,stripVTControlCharacters(ui.frames.filter(s=>s.trim()).at(-1) || ''));
  }
  const press=async(...keys)=>{for(const key of keys){ui.stdin.write(key);await wait(65);}};
  await see(/携带/);
  const click=async label=>{
    const lines=screen().split('\n');
    const i=lines.findIndex(line=>line.includes(label));
    assert(i>=0, label+' not visible');
    const x=displayWidth(lines[i].slice(0,lines[i].indexOf(label)))+2;
    receive({x,y:i+1,button:0});
    await wait(90);
  };
  return {actions,screen,press,see,click,refresh(){f.refresh();ui.rerender(element());}};
}
const enter='\r',back='\x1b',down='\x1b[B',left='\x1b[D';
test('终端可选材料堆栈、取消和确认，预览悟性变化，技能已满明确提醒覆盖',async t=>{
  const f=setup();
  const ui=await terminal(t,f);
  await ui.press('c');
  await ui.see(/提升悟性/);
  await ui.press(enter);
  await ui.see(/4400\.00/);
  await ui.press(down,enter);
  await ui.see(/确认提升悟性/);
  assert.doesNotMatch(ui.screen(),/\bEnd\b/);
  await ui.see(/绑定/);
  await ui.press(back);
  assert.equal(f.sent.length,0);
  await ui.press(enter,enter);
  assert.equal(f.sent[0]?.bagItemId,102);
  await ui.press(back,down,enter,enter);
  await ui.see(/随机覆盖/);
  await ui.press(enter);
  assert.equal(f.sent.length,1,'满技能默认选择取消');
});
test('终端还童和永久放生默认取消，珍兽变更后不能执行旧确认',async t=>{
  const f=setup();
  const ui=await terminal(t,f);
  await ui.press('c',down,down,enter);
  await ui.see(/176%/);
  await ui.press(enter);
  await ui.see(/经验不返还/);
  await ui.press(enter);
  await ui.press(back,'\x1b[F',enter);
  await ui.see(/永久放生/);
  await ui.press(left);
  f.raw.pets[0].pet.locked=true;ui.refresh();await wait(100);
  await ui.press(enter);
  assert.equal(f.sent.length,0);
});
test('终端改名和血药阈值经过确认，技能和材料检查不依赖显示顺序',async t=>{
  const f=setup();
  f.reply(p=>{if(p.action==='rename')f.raw.pets[0].pet.name=p.name;if(p.action==='settings')f.raw.potionThreshold=p.threshold;});
  const ui=await terminal(t,f,80,24);
  await ui.press('c',down,down,down,enter);
  await ui.see(/新的珍兽名称/);
  await ui.press('小蓝',enter,enter);
  assert.equal(f.sent[0]?.name,'小蓝');
  ui.refresh();await wait(100);
  await ui.press(down,enter,down,enter);
  await ui.see(/输入血量阈值/);
  await ui.press('66',enter,enter);
  assert.equal(f.sent[1]?.threshold,66);
});
test('终端大厅查看详情后可单独确认配对，发布和领取按钮可达',async t=>{
  const f=setup();
  f.reply(p=>{
    if(p.action==='breedingList')return {listings:[listing()],page:1,total:1,hasMore:false};
    if(p.action==='breedingDetail')return {listing:listing()};
    if(p.action==='startBreeding')f.board('BREEDING').pair.solo=false;
  });
  const ui=await terminal(t,f);
  await ui.press('b');
  await ui.see(/珍兽笼/);
  await ui.press(enter);
  await ui.see(/青叶/);
  await ui.press(enter);
  await ui.see(/开始繁殖/);
  await ui.press(enter);
  await ui.see(/不可取消/);
  assert.equal(f.sent.length,2);
  await ui.press(left,enter);
  assert.equal(f.sent.at(-1).action,'startBreeding');
  ui.refresh();await ui.see(/领取时间/);
});
test('终端修改择偶条件只修改本地表单，选择发布才发送',async t=>{
  const f=setup();
  const ui=await terminal(t,f);
  await ui.press('b',down,enter);
  await ui.see(/平均资质/);
  await ui.press(down,enter,'172.5',enter);
  await ui.see(/172\.5%/);
  assert.equal(f.sent.length,0);
  await ui.press('p');
  await ui.see(/直接配对/);
  await ui.press(left,enter);
  assert.equal(f.sent[0]?.conditions?.minAverage,172.5);
});
test('相同名字、属性和编号仍须核对珍兽版本，版本变化不能沿用之前的确认',async()=>{
  const f=setup();
  f.raw.pets[0].pet.version=35;
  f.refresh();
  const confirmed=f.args();
  f.raw.pets[0].pet.version=36;
  f.refresh();
  assert.equal((await f.manual.execute('releasePet',confirmed)).ok,false);
  assert.equal(f.sent.length,0);
});
test('领取回包只返回亲本时不宣称成功，不再重复领取',async()=>{
  const f=setup();
  const parent=f.board('BREEDING');f.raw.serverTime+=3700000;f.refresh();
  f.reply(()=>{
    f.raw.boardedPets=[];
    parent.pet.status='OWNED';parent.pet.breedingUsed=true;
    f.raw.pets=[parent];
  });
  const result=await f.manual.execute('claimPetBreeding',f.args());
  assert.equal(result.ok,false);
  assert.match(result.message,/核对/);
  assert.equal(f.sent.length,1);
});
test('没有随身珍兽也可以管理繁殖和撤回',async t=>{
  const f=setup();f.board();f.refresh();
  const ui=await terminal(t,f,80,24);
  await ui.press('b','\x1b[F',enter);
  await ui.see(/等待配对/);
  await ui.press('x');
  await ui.see(/撤回发布/);
  await ui.press(back);
  assert.equal(f.sent.length,0);
});
