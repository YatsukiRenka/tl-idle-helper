import { grades } from '../../node/pet-breeding.mjs';
import { qualities } from '../../node/pet-care.mjs';

const species = { '':'全部种类', mantis:'螳螂', turtle:'乌龟', squirrel:'松鼠', tiger:'老虎',
  crocodile:'鳄鱼', 'sunglasses-cat':'墨镜猫' };
const sex = { '':'全部性别', MALE:'雄', FEMALE:'雌' };
const next = (list,value) => list[(list.indexOf(value) + 1) % list.length];
const percent = n => n == null ? '不限' : n + '%';
const time = t => t ? new Date(t).toLocaleString('zh-CN',{hour12:false}) : '待刷新';
const partner = ad => ad.ownerName + ' 的「' + ad.pet.name + '」';
function description(c) {
  if (!c) return '条件未同步，请刷新';
  return [c.minQuality === '不限' ? '品质不限' : '最低' + c.minQuality, c.minRoot && '悟性≥+' + c.minRoot,
    c.minAverage != null && '平均≥' + percent(c.minAverage),
    ...Object.entries(c.minPercent).map(([k,v]) => qualities[k] + '≥' + percent(v))].filter(Boolean).join(' · ');
}
function compare(a, b) {
  return Object.entries(qualities).map(([k,label],i) => label + '   ' +
    percent(a?.[k] ?? '—').padStart(8) + '    ' + percent(Array.isArray(b) ? b[i]?.percent ?? '—' : b?.[k] ?? '—').padStart(8));
}
function partnerInfo(ad,pet) {
  const p = ad.pet;
  return [[partner(ad) + ' · ' + p.quality,'cyan'],
    p.speciesName + ' · ' + (sex[p.sex] || '—') + ' · ' + p.level + '级 · 悟性 +' + p.root + ' · 平均 ' + percent(p.average),
    '择偶  ' + description(ad.conditions), '发布  ' + time(ad.createdAt),
    ['资质       对方        我的','cyan'], ...compare(p.percentages,pet?.aptitudes),
    '技能  ' + (p.skills.join('、') || '无'), ad.reason ? [ad.reason,'yellow'] : ['满足当前条件','green']];
}

function hallPage(ctx) {
  const { hall, pet, query, filters, go, setForm } = ctx;
  const page = hall.page;
  const pageButton = (key,label,step,enabled) => ({ key,label,reason:enabled ? '' : '已到边界',
    run:()=>query(page + step,filters) });
  return { title:'繁殖大厅 · ' + page + '页 / ' + (hall.total ?? '—') + '条', back:'breed',
    empty:'没有符合筛选条件的发布',
    intro:[[species[filters.species] + ' · ' + sex[filters.sex] + ' · ' +
      (filters.minQuality === '不限' ? '全部品质' : '最低' + filters.minQuality) +
      (filters.onlyCompatible ? ' · 只看可配对' : ''),'gray'], hall.eligibility && [hall.eligibility,'yellow']],
    rows:hall.listings.map(ad => ({ id:ad.id, stamp:ad.revision,
      label:ad.pet.name + (ad.pet.sex === 'MALE' ? '♂' : '♀') + ' ' + ad.pet.quality + ' ' + percent(ad.pet.average),
      button:'查看详情', info:partnerInfo(ad, pet), enter:()=>query(null,null,ad.id) })),
    buttons:[
      {key:'f',label:'筛选',run:()=>{setForm(filters);go('filters');}},
      pageButton('p','上页',-1,page>1),pageButton('n','下页',1,hall.hasMore),
      {key:'r',label:'刷新大厅',run:()=>query(page,filters)},
    ] };
}

function filterPage({ pet, form, setForm, query }) {
  const { minQuality, onlyCompatible } = form;
  const option = (key,label,value) => ({id:key,label,button:'切换',enter:()=>setForm({...form,[key]:value})});
  const unavailable = pet?.disabled.breed || (!pet && '先选符合条件的宝宝');
  const apply = () => query(1,form);
  return { title:'筛选大厅', back:'hall', heading:'筛选条件', intro:['回车切换当前条件，按 f 查询第一页。'],
    rows:[
      option('species',species[form.species],next(Object.keys(species),form.species)),
      option('sex',sex[form.sex],next(Object.keys(sex),form.sex)),
      option('minQuality','最低品质 · ' + minQuality,next(grades,minQuality)),
      { ...option('onlyCompatible','只看我能配的 · ' + (onlyCompatible ? '是' : '否'), !onlyCompatible),
        reason:onlyCompatible ? '' : unavailable },
      {id:'apply',label:'应用筛选',enter:apply},
    ], buttons:[{key:'f',label:'应用筛选',run:apply}] };
}

function editPage({ model, form, setForm, act, onAction, go, keeper }) {
  const { conditions:c, edit, id, stamp } = form;
  const selected = (edit ? model.boardedPets : model.pets)?.find(p=>p.id===id);
  const reason = !selected || selected.stamp !== stamp ? '宝宝或条件已变化，请返回重新选择' :
    keeper || (!edit && selected.disabled.breed) || '';
  const update = values => setForm({ ...form, conditions:{ ...c,...values } });
  const field = (key,label) => {
    const avg = key === 'minAverage';
    const value = avg ? c.minAverage : c.minPercent[key];
    return { id:key, label:label + ' · ' + percent(value), button:'填写',
      enter:() => onAction({ input:{ title:label, label:'输入 80～228 的百分数，最多两位小数，留空不限',
        initial:value ?? '', replaceInitial:true, maxLength:6,
        validate:v=>v && (!/^\d{2,3}(?:\.\d{1,2})?$/.test(v) || Number(v)<80 || Number(v)>228) ?
          '范围 80～228，最多两位小数' : '',
        onSubmit:({value:v})=>{
          if (avg) update({minAverage:v ? Number(v) : null});
          else {
            const minPercent={...c.minPercent};
            if(v) minPercent[key]=Number(v); else delete minPercent[key];
            update({minPercent});
          }
        } } }),
    };
  };
  const label = edit ? '保存条件' : '发布繁殖';
  const submit = () => act(edit ? 'updatePetBreeding' : 'publishPetBreeding',selected,{conditions:c},
    '确认' + label, '「' + selected.name + '」 · ' + description(c) +
    '\n符合条件的玩家可以直接配对，配对后将消耗终生繁殖资格。\n宝宝交给云飘飘保管，并预留一个二代栏位。匹配前可撤回。',
    { defaultCancel:true, onSuccess:()=>go('mine') });
  return { title:label, back:edit ? 'mine':'breed', heading:(selected?.name || '未选择') + ' · 择偶条件',
    intro:[[description(c),'cyan'],'条件需同时满足。修改后按 p 确认提交。',reason && [reason,'yellow']],
    rows:[
      {id:'quality',label:'最低品质 · ' + c.minQuality,button:'切换',enter:()=>update({minQuality:next(grades,c.minQuality)})},
      field('minAverage','平均资质'),
      {id:'root',label:'最低悟性 · ' + (c.minRoot ? '+' + c.minRoot : '不限'),button:'切换',enter:()=>update({minRoot:(c.minRoot+1)%10})},
      ...Object.entries(qualities).map(([k,n])=>field(k,n + '资质')),
      {id:'confirm',label,enter:submit,reason},
    ], buttons:[{key:'p',label,run:submit,reason}] };
}

function minePage({ model, chosen, keeper, startEdit, act, go }) {
  const boarded = model.boardedPets || [];
  const target = chosen.mine == null ? boarded[0] : boarded.find(p=>p.id===chosen.mine);
  const buttons = target?.status === 'WAITING' ? [{key:'x',label:'撤回发布',reason:keeper,
    run:()=>act('cancelPetBreeding',target,{},'撤回发布','领回「' + target.name +
      '」并释放预留栏位，未匹配时不消耗繁殖资格。',{onSuccess:()=>go('breed')})}] : [];
  const now = model.serverTime && model.receivedAt ? model.serverTime + Math.max(0,Date.now()-model.receivedAt) : null;
  return { title:'我的繁殖 · ' + boarded.length, back:'breed', heading:'云飘飘保管 · 预留 ' + (model.reserved || 0) + ' 栏',
    empty:'暂无已发布或繁殖中的宝宝', buttons,
    rows:boarded.map(p=>{
      const intro = [[p.name + p.sex + ' · ' + p.quality + ' · ' + p.level + '级','cyan']];
      if(p.status==='WAITING') return { id:p.id, stamp:p.stamp, label:p.name+' · 等待配对',button:'修改条件',
        info:[...intro,'发布于 ' + time(p.listing?.createdAt),description(p.listing?.conditions),'按 x 撤回发布，取回宝宝。'],
        reason:p.listing?.conditions ? '' : '发布信息缺失，请刷新', enter:()=>startEdit(p,true) };
      const pair = p.pair, ready = now && pair?.readyAt && pair.readyAt <= now;
      const minutes = Math.max(0, Math.ceil((pair?.readyAt - now)/60000));
      return { id:p.id, stamp:p.stamp, label:p.name + (ready ? ' · 可领取' : ' · 繁殖中'),button:'领取',
        info:[...intro,pair?.solo ? '珍兽笼单人繁殖' : '配对繁殖  ' + (pair?.parents.filter(Boolean).join(' × ') || ''),
          '领取时间  ' + time(pair?.readyAt),ready ? ['可领取原宝宝和二代','green'] :
            now && pair?.readyAt ? '预计剩余 ' + minutes + ' 分钟' : '时间未同步，按 r 刷新',
          ...pair && !pair.solo ? ['资质      亲本一      亲本二',...compare(pair.parentA,pair.parentB)] : []],
        reason:!ready ? '未到领取时间，请稍后刷新' : keeper,
        enter:()=>act('claimPetBreeding',p,{},'领取原宝宝和二代','领回「' + p.name +
          '」和二代宝宝？原有托管设置可能会继续处理领回的珍兽。',{onSuccess:()=>go('breed')}) };
    }) };
}

export function breedingPage(ctx) {
  const { page, pet, model, act, go, query, filters, setForm, keeper, detail } = ctx;
  const reason = pet?.disabled.breed || (!pet && '请先在随身列表选择宝宝') || '';
  const startEdit = (selected, edit) => {
    const conditions = edit ? selected.listing.conditions :
      { minQuality:grades.includes(selected.quality) ? selected.quality : '不限', minRoot:0, minAverage:null, minPercent:{} };
    setForm({conditions,id:selected.id,stamp:selected.stamp,edit});
    go('edit');
  };
  if (page === 'hall') return hallPage(ctx);
  if (page === 'filters') return filterPage(ctx);
  if (page === 'edit') return editPage(ctx);
  if (page === 'mine') return minePage({...ctx,startEdit});
  if (page === 'detail') return { title:'配对详情', back:'hall',
    rows:[{id:detail.id,label:'开始繁殖',button:'开始繁殖',info:partnerInfo(detail,pet),
      reason: reason || detail.reason || (pet?.stamp !== detail.petStamp ? '宝宝已变化，请重新查看详情' : keeper),
      enter:()=>act('startPetBreeding',pet,{listingId:detail.id,revision:detail.revision},
        '确认配对繁殖','「' + pet.name + '」与' + partner(detail) + '配对。\n' + description(detail.conditions) +
        '\n双方各消耗一次终生繁殖资格，开始后不可取消，1 小时后领取。', {defaultCancel:true,onSuccess:()=>go('mine')})}] };
  if (page === 'solo') return { title:'珍兽笼单人繁殖',back:'breed',rows:[
    {id:'solo',label:'开始单人繁殖',button:'开始繁殖', reason:reason || (model.breedingCages < 1 ? '缺少珍兽笼' : keeper),
      info:[['珍兽笼 ×' + model.breedingCages,'cyan'],'消耗 1 个珍兽笼，1 小时后可领取原宝宝和二代。'],
      enter:()=>act('soloPetBreeding',pet,{},'确认单人繁殖',
        '消耗 1 个珍兽笼和「' + pet.name + '」的一次终生繁殖资格。\n开始后不可取消，1 小时后可领取原宝宝和二代。',
        {defaultCancel:true,onSuccess:()=>go('mine')})}] };
  return { title:'珍兽繁殖', intro:[['可用栏位 ' + (model.freeSlots ?? '—') + '/' + (model.capacity ?? '—') +
    '    珍兽笼 ×' + (model.breedingCages ?? '—'),'cyan'],reason && [reason,'yellow'],
    keeper && [keeper + '，可先浏览大厅。','yellow']],
    rows:[
      {id:'hall',label:'繁殖大厅',info:['浏览发布、筛选同种异性宝宝、对比资质和择偶条件。'],
        enter:()=>query(1,{...filters,onlyCompatible:!reason && filters.onlyCompatible})},
      {id:'publish',label:'发布繁殖',reason,info:['选择品质、平均与单项资质、悟性要求。'],enter:()=>startEdit(pet,false)},
      {id:'solo',label:'珍兽笼单人繁殖',reason,info:['使用 1 个珍兽笼，无需寻找配对。'],enter:()=>go('solo')},
      {id:'mine',label:'我的繁殖 · ' + (model.boardedPets?.length || 0),
        info:['查看进度、修改择偶条件、撤回发布或领取宝宝。'],enter:()=>go('mine')},
    ] };
}
