import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, Text } from 'ink';
import htm from 'htm';
import { TLPolicy } from '../../core/policy.mjs';
import { TRADE_RULE_CHOICES } from '../../core/settings.mjs';
import { Panel, Selectable, listMove, useFocusHint, useFocusZone, useListWindow, useRequestFocus,
  useScreenActions, useScreenCursor } from '../ui-layout.mjs';
import { truncateDisplay } from '../ui-format.mjs';

const html = htm.bind(React.createElement);
const ZONE = 'autopilot-settings-editor';
const MAX_RULES = 10;
const CUSTOM_ITEM = Symbol('custom trade item');

function rulesFor(kind, rules) {
  return TLPolicy.tradeConfig({ [kind]: Array.isArray(rules) ? rules : [] })[kind];
}

function pairValue(choices, value) {
  return choices.find(([choice]) => String(choice) === String(value))?.[1] || String(value ?? '');
}

function displayTradeItem(kind, value, candidates = {}, fromWarehouse = false, rule = {}) {
  const category = TRADE_RULE_CHOICES.itemCategories.find(([key]) => String(key) === String(value));
  if (category) return category[1];
  if (kind === 'sell') {
    if (!value) return '请选择物品';
    const found = sourceItems(candidates, kind, rule, fromWarehouse)
      .find(([id]) => String(id) === String(value));
    return found?.[1] || `物品 #${value}`;
  }
  return value || '指定给我的商品';
}

function itemId(entry) {
  const value = Number(entry?.itemId ?? entry?.itemTmpl?.id ?? entry?.tmplId ?? entry?.id);
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

function itemName(entry) {
  return String(entry?.name ?? entry?.itemTmpl?.name ?? entry?.itemName ?? '').trim();
}

function itemCount(entry) {
  const value = Number(entry?.count ?? entry?.quantity ?? 0);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function sourceItems(candidates, kind, rule, fromWarehouse) {
  const prepared = candidates?.[kind === 'sell' ? 'sellItems' : 'buyItems'];
  if (Array.isArray(prepared)) {
    return prepared.map((entry) => Array.isArray(entry)
      ? entry
      : [entry?.value ?? entry?.id ?? entry?.itemId ?? entry?.name, entry?.label ?? entry?.name ?? String(entry?.value ?? entry?.id ?? '')])
      .filter(([value, label]) => value != null && String(label || '').trim());
  }

  const bag = Array.isArray(candidates?.bagItems) ? candidates.bagItems
    : Array.isArray(candidates?.items) ? candidates.items : [];
  const warehouse = (kind === 'buy' || fromWarehouse) && Array.isArray(candidates?.warehouseItems)
    ? candidates.warehouseItems : [];
  const entries = [...bag, ...warehouse];

  if (kind === 'buy') {
    return [...new Set(entries.map(itemName).filter(Boolean))].map((name) => [name, name]);
  }

  const grouped = new Map();
  for (const entry of entries) {
    const id = itemId(entry);
    const count = itemCount(entry);
    if (entry?.isBound || entry?.bound || !id || !count) continue;
    const current = grouped.get(id) || { name: itemName(entry) || `物品 #${id}`, count: 0 };
    current.count += count;
    grouped.set(id, current);
  }

  const result = [...grouped].map(([id, item]) => [id, `${item.name} ×${item.count}`]);
  if (rule?.item && !result.some(([id]) => String(id) === String(rule.item)))
    result.push([rule.item, `物品 #${rule.item}`]);
  return result;
}

function itemChoices(kind, rule, candidates, fromWarehouse) {
  if (kind === 'sell') {
    const choices = [...TRADE_RULE_CHOICES.itemCategories, ...sourceItems(candidates, kind, rule, fromWarehouse)];
    if (!rule.item) choices.push([0, '请选择物品']);
    return choices;
  }

  const choices = [['', '留空（只采购指定给我的商品）'], ...TRADE_RULE_CHOICES.itemCategories,
    ...sourceItems(candidates, kind, rule, fromWarehouse)];
  if (!choices.some(([value]) => String(value) === String(rule.item)))
    choices.push([rule.item, rule.item || '留空（只采购指定给我的商品）']);
  choices.push([CUSTOM_ITEM, '输入其他物品名称…']);
  return choices;
}

function fieldList(kind, rule, candidates, fromWarehouse) {
  const fields = [
    { key: 'on', label: '启用', type: 'boolean' },
    { key: 'item', label: '物品', type: kind === 'sell' ? 'choice' : 'buyItem',
      choices: itemChoices(kind, rule, candidates, fromWarehouse),
      help: kind === 'sell' ? '只上架未绑定的道具和材料；大类需指定角色 ID 或玩家名称。'
        : '按物品名完全一致匹配；大类或留空时只采购指定给你的商品。' },
  ];

  if (kind === 'sell') {
    fields.push({ key: 'maxMode', label: '启用每单最大个数', type: 'boolean', help: '开启后可设置每单最少和最多个数。' });
    fields.push({ key: 'count', label: rule.maxMode ? '每单最大个数' : '每单个数', type: 'number', min: 1, max: 9999999, integer: true });
    if (rule.maxMode) fields.push({ key: 'minCount', label: '每单最少个数', type: 'number', min: 1, max: rule.count, integer: true });
    fields.push({ key: 'priceMode', label: '计价方式', type: 'choice', choices: TRADE_RULE_CHOICES.sellPriceMode,
      help: '按物品单价计价时，整单价向上取整。' });
    fields.push({ key: rule.priceMode === 'unit' ? 'unitPrice' : 'price',
      label: rule.priceMode === 'unit' ? '物品单价' : '每单价格', type: 'number',
      min: rule.priceMode === 'unit' ? 0.01 : 1, max: rule.priceMode === 'unit' ? undefined : 2000000000,
      step: rule.priceMode === 'unit' ? 0.01 : 1, integer: rule.priceMode !== 'unit' });
    fields.push({ key: 'currency', label: '计价货币', type: 'choice', choices: TRADE_RULE_CHOICES.currency });
    fields.push({ key: 'targetId', label: '指定角色 ID', type: 'text', help: '与玩家名称二选一。' });
    fields.push({ key: 'targetName', label: '指定玩家名称', type: 'text', help: '填写完整名称；与角色 ID 二选一。' });
    fields.push({ key: 'keep', label: fromWarehouse ? '背包和仓库保留' : '背包保留', type: 'number', min: 0, integer: true });
  } else {
    fields.push({ key: 'mode', label: '模式', type: 'choice', choices: TRADE_RULE_CHOICES.buyMode });
    if (rule.mode === 'count') {
      fields.push({ key: 'count', label: '数量', type: 'number', min: 1, integer: true, unit: '件' });
      fields.push({ key: 'overbuy', label: '允许多买', type: 'boolean', help: '余量不足时也买下整单。' });
    }
    fields.push({ key: 'maxUnit', label: '单价上限', type: 'number', min: 0.01, step: 0.01 });
    fields.push({ key: 'currency', label: '计价货币', type: 'choice', choices: TRADE_RULE_CHOICES.currency });
    fields.push({ key: 'onlyMine', label: '仅采购指定给我的', type: 'boolean', disabled: TLPolicy.tradeNeedsTarget(rule.item) });
    fields.push({ key: 'budget', label: '累计花费上限', type: 'number', min: 0, integer: true,
      help: '0 不限；使用元宝时必填。' });
  }
  return fields;
}

function fieldValue(kind, field, rule, candidates, fromWarehouse) {
  const value = rule[field.key];
  if (field.key === 'item') return displayTradeItem(kind, value, candidates, fromWarehouse, rule);
  if (field.type === 'boolean') return field.disabled ? '是（由物品决定）' : value ? '是' : '否';
  if (field.type === 'choice') return pairValue(field.choices, value);
  if (field.type === 'text') return value || '未填写';
  return `${value ?? 0}${field.unit ? ` ${field.unit}` : ''}`;
}

function ruleSummary(kind, rule, candidates, fromWarehouse) {
  const item = displayTradeItem(kind, rule.item, candidates, fromWarehouse, rule);
  const enabled = rule.on ? '' : '（已停用）';
  if (kind === 'sell') {
    const price = rule.priceMode === 'unit' ? `单价 ${rule.unitPrice}` : `每单 ${rule.price}`;
    const count = rule.maxMode ? `${rule.minCount}–${rule.count} 件` : `${rule.count} 件`;
    return `${item} · ${count} · ${price}${enabled}`;
  }
  const count = rule.mode === 'count' ? `${rule.count} 件` : '持续';
  const price = `${pairValue(TRADE_RULE_CHOICES.currency, rule.currency)} 单价≤${rule.maxUnit}`;
  return `${item} · ${count} · ${price}${enabled}`;
}

function valueForCommit(kind, field, value) {
  if (field.key === 'item' && kind === 'buy') return String(value).trim();
  if (field.type === 'number') return Number(value);
  return value;
}

function validateFieldValue(kind, field, value, rule) {
  if (field.key === 'targetId') {
    const targetId = String(value ?? '').trim();
    if (targetId && (!/^\d+$/u.test(targetId) || !/[1-9]/u.test(targetId)))
      return '角色 ID 必须是正整数';
  }
  if (field.key === 'item' && kind === 'sell') {
    const isCategory = TRADE_RULE_CHOICES.itemCategories.some(([category]) => category === value);
    const itemIdValue = Number(value);
    if (!isCategory && (!Number.isSafeInteger(itemIdValue) || itemIdValue <= 0))
      return '请选择有效物品';
  }
  if (field.key === 'currency' && !TRADE_RULE_CHOICES.currency.some(([currency]) => currency === value))
    return '请选择有效币种';
  if (field.type !== 'number') return '';
  if (!Number.isFinite(value)) return '请输入有效数字';
  if (field.integer && !Number.isSafeInteger(value)) return `${field.label}必须是有效整数`;
  if (field.min != null && value < field.min) return `${field.label}不能小于 ${field.min}`;
  if (field.max != null && value > field.max) return `${field.label}不能大于 ${field.max}`;
  if (field.step === 0.01 && Math.abs(value * 100 - Math.round(value * 100)) > 1e-8)
    return `${field.label}最多两位小数`;
  if (field.key === 'count' && kind === 'sell' && rule.maxMode && value < Number(rule.minCount))
    return '最多个数不能小于最少个数，请先降低每单最少个数';
  if (field.key === 'minCount' && value > Number(rule.count)) return '每单最少个数不能超过最多个数';
  return '';
}

function draftCompletionMessage(kind, rule, touched) {
  if (!touched.has('item')) return '请选择物品后再保存规则';
  if (kind === 'sell') {
    const priceField = rule.priceMode === 'unit' ? 'unitPrice' : 'price';
    if (!touched.has(priceField)) return '请设置价格后再保存规则';
    if (!touched.has('count')) return '请设置每单个数后再保存规则';
    if (rule.maxMode && !touched.has('minCount')) return '请设置每单最少个数后再保存规则';
    const isCategory = TRADE_RULE_CHOICES.itemCategories.some(([category]) => category === rule.item);
    if (isCategory && !rule.targetId && !rule.targetName)
      return '大类规则需要指定角色 ID 或玩家名称';
  } else {
    if (!touched.has('maxUnit')) return '请设置单价上限后再保存规则';
    if (rule.mode === 'count' && !touched.has('count')) return '请设置采购数量后再保存规则';
    if (rule.currency === 2 && (!rule.budget || !touched.has('budget')))
      return '元宝采购请设置累计花费上限';
  }
  return '';
}

export function SettingsTradeEditor({ kind = 'sell', rules: initialRules = [], columns = 80, rows = 18,
  onSave = async () => true, onClose = () => {}, onToast = () => {}, candidates = {}, fromWarehouse = false,
  dimmed = false }) {
  const validKind = kind === 'buy' ? 'buy' : 'sell';
  const [rules, setRules] = useState(() => rulesFor(validKind, initialRules));
  const [selectedRule, setSelectedRule] = useScreenCursor(`settings-trade-rule-${validKind}`, 0);
  const [selectedField, setSelectedField] = useScreenCursor(`settings-trade-field-${validKind}`, 0);
  const [mode, setMode] = useState('rules');
  const [choiceIndex, setChoiceIndex] = useState(0);
  const [editDraft, setEditDraft] = useState(null);
  const [draftRule, setDraftRule] = useState(null);
  const [draftTouched, setDraftTouched] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const busyRef = useRef(false);
  const requestFocus = useRequestFocus();
  const propSignature = JSON.stringify(initialRules);
  const lastPropSignature = useRef(propSignature);

  useEffect(() => {
    if (propSignature === lastPropSignature.current) return;
    if (busyRef.current || mode !== 'rules') return;
    lastPropSignature.current = propSignature;
    setRules(rulesFor(validKind, initialRules));
  }, [initialRules, mode, propSignature, validKind]);

  const currentRule = draftRule && selectedRule === rules.length ? draftRule : rules[selectedRule];
  const fields = useMemo(() => currentRule
    ? fieldList(validKind, currentRule, candidates, fromWarehouse) : [],
  [validKind, currentRule, candidates, fromWarehouse]);
  const field = fields[Math.min(selectedField, Math.max(0, fields.length - 1))];
  const choices = field?.choices || [];
  const listCapacity = Math.max(1, rows - 5);
  const itemDataLoading = mode === 'choices' && field?.key === 'item' && candidates?.loaded === false;
  const choiceCapacity = Math.max(1, listCapacity - Number(itemDataLoading));
  const ruleEntries = rules.length + (rules.length < MAX_RULES ? 1 : 0);
  const ruleWindow = useListWindow(ruleEntries, selectedRule, listCapacity);
  const fieldWindow = useListWindow(fields.length, selectedField, listCapacity);
  const choiceWindow = useListWindow(choices.length, choiceIndex, choiceCapacity);

  useEffect(() => {
    if (selectedRule > rules.length) setSelectedRule(rules.length);
    if (selectedRule === rules.length && rules.length >= MAX_RULES) setSelectedRule(MAX_RULES - 1);
  }, [rules.length, selectedRule, setSelectedRule]);

  useEffect(() => {
    if (selectedField >= fields.length) setSelectedField(Math.max(0, fields.length - 1));
  }, [fields.length, selectedField, setSelectedField]);

  const help = mode === 'fields' && field ? field.help || field.label
    : mode === 'choices' && field ? field.help || field.label
      : mode === 'input' && field ? field.help || field.label
        : validKind === 'sell' ? '↑/↓ 选择规则　Enter 编辑　a 添加　d 删除　Esc 返回'
          : '↑/↓ 选择规则　Enter 编辑　a 添加　d 删除　Esc 返回';
  const hint = status || help;
  useFocusHint(ZONE, hint);

  function currentChoiceIndex(fieldValue, descriptor = field) {
    const found = descriptor?.choices?.findIndex(([value]) => Object.is(value, fieldValue) || String(value) === String(fieldValue));
    return Math.max(0, found ?? 0);
  }

  async function persist(operation, optimisticRules, expected = null, beforeRule = null) {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setStatus('正在保存…');
    try {
      const result = await onSave(operation);
      if (result === false || result?.ok === false) {
        const message = result?.message || result?.error || '保存设置失败';
        setStatus(message);
        onToast(message, 'warning');
        return false;
      }
      const stored = Array.isArray(result?.value) ? rulesFor(validKind, result.value)
        : Array.isArray(result?.data?.value) ? rulesFor(validKind, result.data.value)
          : optimisticRules;
      setRules(stored);
      const index = operation.type === 'add' ? stored.length - 1
        : operation.type === 'delete' ? Math.min(selectedRule, stored.length - 1) : selectedRule;
      if (index >= 0) setSelectedRule(index);
      if (operation.type === 'add') {
        setDraftRule(null);
        setDraftTouched(new Set());
        setMode('fields');
        setSelectedField(0);
      }
      if (operation.type === 'delete' && stored.length === 0) setMode('rules');
      const storedRule = stored[index];
      let adjustedKey = expected && storedRule
        ? Object.keys(expected).find((key) => !Object.is(storedRule[key], expected[key])) : null;
      if (!adjustedKey && beforeRule && storedRule)
        adjustedKey = Object.keys(storedRule).find((key) => !Object.hasOwn(expected || {}, key) &&
          !Object.is(storedRule[key], beforeRule[key]));
      if (adjustedKey) {
        const adjustedField = fieldList(validKind, storedRule, candidates, fromWarehouse).find((entry) => entry.key === adjustedKey);
        setStatus(`已调整为 ${adjustedField?.label || adjustedKey}：${adjustedField
          ? fieldValue(validKind, adjustedField, storedRule, candidates, fromWarehouse) : storedRule[adjustedKey]}`);
      } else setStatus('已保存');
      return true;
    } catch (error) {
      const message = String(error?.message || error || '保存设置失败');
      setStatus(message);
      onToast(message, 'warning');
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function addRule() {
    if (busy || draftRule || rules.length >= MAX_RULES) return;
    const rule = TLPolicy.tradeRule({ on: false, onlyMine: true }, TLPolicy.tradeRuleId(), validKind);
    setDraftRule(rule);
    setDraftTouched(new Set());
    setSelectedRule(rules.length);
    setSelectedField(0);
    setMode('fields');
    setStatus('新规则尚未保存，完成必填项后按 s 保存');
  }

  function discardDraft() {
    setDraftRule(null);
    setDraftTouched(new Set());
    setSelectedRule(Math.min(selectedRule, Math.max(0, rules.length - 1)));
    setMode('rules');
    setEditDraft(null);
    setStatus('已取消未保存的规则');
  }

  async function deleteRule(index = selectedRule) {
    if (draftRule && index === rules.length) {
      discardDraft();
      return;
    }
    if (busy || index < 0 || index >= rules.length) return;
    const nextRules = rules.filter((_, ruleIndex) => ruleIndex !== index);
    const saved = await persist({ type: 'delete', index, ruleId: rules[index].id }, nextRules);
    if (saved && nextRules.length) setSelectedRule(Math.min(index, nextRules.length - 1));
  }

  async function saveFieldValue(descriptor, value, { allowEmptyBuyItem = false } = {}) {
    if (busy || !currentRule || descriptor.disabled) {
      if (descriptor?.disabled) setStatus('该项由物品类别决定');
      return;
    }
    if (draftRule && selectedRule === rules.length && descriptor.key === 'on') {
      setStatus('新规则保存后才能启用');
      return;
    }
    if (descriptor.key === 'item' && validKind === 'buy' && !String(value ?? '').trim() && !allowEmptyBuyItem) {
      setStatus('物品名称不能为空；如需采购指定给我的商品，请选择留空选项');
      return;
    }
    const normalized = valueForCommit(validKind, descriptor, value);
    const validation = validateFieldValue(validKind, descriptor, normalized, currentRule);
    if (validation) {
      setStatus(validation);
      return;
    }
    const changes = { [descriptor.key]: normalized };
    if (descriptor.key === 'item' && validKind === 'buy' && TLPolicy.tradeNeedsTarget(normalized))
      changes.onlyMine = true;
    const nextRule = TLPolicy.tradeRule({ ...currentRule, ...changes }, currentRule.id, validKind);
    if (draftRule && selectedRule === rules.length) {
      setDraftRule(nextRule);
      setDraftTouched((current) => new Set([...current, descriptor.key]));
      setMode('fields');
      setEditDraft(null);
      setStatus('字段已填写，规则尚未保存');
      return;
    }
    const nextRules = rules.map((rule, index) => index === selectedRule ? nextRule : rule);
    const saved = await persist({ type: 'update', index: selectedRule, ruleId: currentRule.id,
      value: changes }, nextRules, changes, currentRule);
    if (saved) {
      setMode('fields');
      setEditDraft(null);
    }
  }

  async function saveDraft() {
    if (busy || !draftRule || selectedRule !== rules.length) return;
    const completion = draftCompletionMessage(validKind, draftRule, draftTouched);
    if (completion) {
      setStatus(completion);
      return;
    }
    const rule = TLPolicy.tradeRule({ ...draftRule, on: false }, draftRule.id, validKind);
    const invalidField = fieldList(validKind, rule, candidates, fromWarehouse)
      .map((entry) => validateFieldValue(validKind, entry, rule[entry.key], rule))
      .find(Boolean);
    if (invalidField) {
      setStatus(invalidField);
      return;
    }
    await persist({ type: 'add', value: rule }, [...rules, rule]);
  }

  function beginFieldEdit(descriptor) {
    if (descriptor.disabled) {
      setStatus('该项由物品类别决定');
      return;
    }
    if (descriptor.type === 'boolean') {
      void saveFieldValue(descriptor, !currentRule[descriptor.key]);
      return;
    }
    if (descriptor.type === 'choice' || descriptor.type === 'buyItem') {
      setChoiceIndex(currentChoiceIndex(currentRule[descriptor.key], descriptor));
      setMode('choices');
      return;
    }
    setEditDraft(String(currentRule[descriptor.key] ?? ''));
    setMode('input');
  }

  function selectRule(index, open = false) {
    setSelectedRule(index);
    if (open && index < rules.length) {
      setSelectedField(0);
      setMode('fields');
    }
  }

  async function chooseOption(index = choiceIndex) {
    const option = choices[index];
    if (!option || !field) return;
    if (option[0] === CUSTOM_ITEM) {
      setMode('input');
      setEditDraft(String(currentRule.item ?? ''));
      return;
    }
    await saveFieldValue(field, option[0], {
      allowEmptyBuyItem: validKind === 'buy' && field.key === 'item' && option[0] === '',
    });
  }

  async function commitInput() {
    if (!field) return;
    if (field.type === 'number') {
      const valid = /^[-+]?(?:\d+\.?\d*|\.\d+)$/u.test(editDraft || '') && Number.isFinite(Number(editDraft));
      if (!valid) {
        setStatus('请输入有效数字');
        return;
      }
      await saveFieldValue(field, Number(editDraft));
      return;
    }
    await saveFieldValue(field, editDraft ?? '');
  }

  const onKey = (input, key) => {
    if (busy) return true;
    if (mode === 'input') {
      if (key.escape) {
        setMode('fields');
        setEditDraft(null);
        setStatus('');
      } else if (key.return) void commitInput();
      else if (key.backspace || key.delete) setEditDraft((value) => String(value || '').slice(0, -1));
      else if (input) {
        const allowed = field?.type === 'number'
          ? (field.integer ? /^[-+]?\d*$/u : /^[-+]?\d*\.?\d*$/u).test(input)
          : true;
        if (allowed) setEditDraft((value) => String(value || '') + input);
        else setStatus('数字字段只接受数字');
      }
      return true;
    }
    if (mode === 'choices') {
      if (key.escape) {
        setMode('fields');
        setStatus('');
        return true;
      }
      const next = listMove(choiceIndex, choices.length, key, choiceCapacity);
      if (next !== undefined) {
        setChoiceIndex(next);
        return true;
      }
      if (key.return) void chooseOption();
      return key.return;
    }
    if (mode === 'fields') {
      if (key.escape) {
        if (draftRule) {
          discardDraft();
          return true;
        }
        setMode('rules');
        setStatus('');
        return true;
      }
      if (draftRule && input.toLowerCase() === 's') {
        void saveDraft();
        return true;
      }
      if (input.toLowerCase() === 'd') {
        void deleteRule(selectedRule);
        return true;
      }
      const next = listMove(selectedField, fields.length, key, listCapacity);
      if (next !== undefined) {
        setSelectedField(next);
        setStatus('');
        return true;
      }
      if (key.return && field) {
        beginFieldEdit(field);
        return true;
      }
      return false;
    }

    if (key.escape) {
      onClose();
      return true;
    }
    if (input.toLowerCase() === 'a') {
      void addRule();
      return true;
    }
    if (input.toLowerCase() === 'd') {
      if (selectedRule < rules.length) void deleteRule(selectedRule);
      else setStatus('先选择一条规则');
      return true;
    }
    const next = listMove(selectedRule, ruleEntries, key, listCapacity);
    if (next !== undefined) {
      selectRule(next);
      setStatus('');
      return true;
    }
    if (key.return) {
      if (selectedRule >= rules.length) void addRule();
      else selectRule(selectedRule, true);
      return true;
    }
    return false;
  };

  useFocusZone(ZONE, { main: true, order: 0, editing: mode === 'input', onKey });
  useLayoutEffect(() => {
    requestFocus(ZONE);
  }, [requestFocus]);

  const draftReason = draftRule ? draftCompletionMessage(validKind, draftRule, draftTouched) : '';
  const actions = mode === 'rules'
    ? [
      { key: 'a', label: '添加规则', run: () => { void addRule(); } },
      { key: 'd', label: '删除规则', reason: selectedRule >= rules.length ? '先选择一条规则' : undefined,
        run: () => { void deleteRule(selectedRule); } },
      { key: 'Esc', label: '返回', run: onClose },
    ]
    : mode === 'fields'
      ? [
        { key: 'Enter', label: '编辑字段', run: () => { if (field) beginFieldEdit(field); } },
        ...(draftRule ? [{ key: 's', label: '保存规则', reason: draftReason || undefined,
          run: () => { void saveDraft(); } }] : []),
        { key: 'd', label: draftRule ? '取消新规则' : '删除规则', run: () => { void deleteRule(selectedRule); } },
        { key: 'Esc', label: draftRule ? '取消新规则' : '返回规则', run: () => {
          if (draftRule) discardDraft();
          else setMode('rules');
        } },
      ]
      : mode === 'choices'
        ? [{ key: 'Enter', label: '确定', run: () => { void chooseOption(); } },
          { key: 'Esc', label: '返回字段', run: () => setMode('fields') }]
        : [{ key: 'Enter', label: '保存', run: () => { void commitInput(); } },
          { key: 'Esc', label: '取消', run: () => { setMode('fields'); setEditDraft(null); } }];
  useScreenActions(actions);

  const title = mode === 'rules' ? `${validKind === 'sell' ? '上架' : '采购'}规则 ${rules.length}/${MAX_RULES}`
    : mode === 'fields' ? `编辑${validKind === 'sell' ? '上架' : '采购'}规则 ${selectedRule + 1}/${Math.max(1, rules.length)}`
      : mode === 'choices' ? `选择${field?.label || '选项'}`
        : `编辑${field?.label || '字段'}`;
  const addIndex = rules.length;
  const ruleStart = ruleWindow.start;
  const ruleEnd = ruleWindow.end;
  const fieldStart = fieldWindow.start;
  const fieldEnd = fieldWindow.end;
  const choiceStart = choiceWindow.start;
  const choiceEnd = choiceWindow.end;

  return html`<${Panel} title=${title} zone=${ZONE} columns=${columns} rows=${rows}>
    <${Box} flexDirection="column" flexGrow=${1} overflow="hidden">
      ${mode === 'rules' ? html`<${React.Fragment}>
        ${rules.length ? rules.slice(ruleStart, Math.min(ruleEnd, rules.length)).map((rule, offset) => {
          const index = ruleStart + offset;
          const summary = truncateDisplay(ruleSummary(validKind, rule, candidates, fromWarehouse), columns - 7);
          return html`<${Selectable} key=${rule.id || index} zone=${ZONE} width=${columns - 4}
            selected=${selectedRule === index} dimColor=${dimmed || !rule.on}
            hint="Enter 编辑规则" onClick=${() => selectRule(index, true)}
            onWheel=${(delta) => selectRule(Math.max(0, Math.min(ruleEntries - 1, selectedRule + delta * 3)))}>
            ${`${selectedRule === index ? '› ' : '  '}${index + 1}. ${summary}`}
          </${Selectable}>`;
        }) : html`<${Text} dimColor>还没有规则</${Text}>`}
        ${rules.length < MAX_RULES && addIndex >= ruleStart && addIndex < ruleEnd ? html`
          <${Selectable} zone=${ZONE} width=${columns - 4} selected=${selectedRule === addIndex} dimColor=${dimmed}
            hint="添加规则" onClick=${() => { selectRule(addIndex); void addRule(); }}>
            ${`${selectedRule === addIndex ? '› ' : '  '}添加${validKind === 'sell' ? '上架' : '采购'}规则`}
          </${Selectable}>` : null}
        ${rules.length > listCapacity ? html`<${Text} dimColor>${`规则 ${ruleStart + 1}-${ruleEnd} / ${ruleEntries}`}</${Text}>` : null}
      </${React.Fragment}>` : null}
      ${mode === 'fields' ? html`<${React.Fragment}>
        ${fields.slice(fieldStart, fieldEnd).map((entry, offset) => {
          const index = fieldStart + offset;
          const isEditing = mode === 'input' && selectedField === index;
          const value = isEditing ? `${editDraft ?? ''}▏`
            : fieldValue(validKind, entry, currentRule || {}, candidates, fromWarehouse);
          const text = truncateDisplay(`${entry.label}：${value}`, columns - 6);
          const draftLocked = Boolean(draftRule && entry.key === 'on');
          return html`<${Selectable} key=${entry.key} zone=${ZONE} width=${columns - 4}
            selected=${selectedField === index} dimColor=${dimmed || entry.disabled || draftLocked}
            hint=${draftLocked ? '保存规则后才能启用' : entry.help || entry.label}
            onClick=${() => { setSelectedField(index); beginFieldEdit(entry); }}
            onWheel=${(delta) => setSelectedField(Math.max(0, Math.min(fields.length - 1, selectedField + delta * 3)))}>
            ${`${selectedField === index ? '› ' : '  '}${text}`}
          </${Selectable}>`;
        })}
      </${React.Fragment}>` : null}
      ${mode === 'choices' ? html`<${React.Fragment}>
        ${choices.length ? choices.slice(choiceStart, choiceEnd).map(([value, label], offset) => {
          const index = choiceStart + offset;
          const active = Object.is(value, currentRule?.[field?.key]) || String(value) === String(currentRule?.[field?.key]);
          return html`<${Selectable} key=${String(value)} zone=${ZONE} width=${columns - 4}
            selected=${choiceIndex === index} active=${active} dimColor=${dimmed}
            hint=${`选择${field?.label || '选项'}`} onClick=${() => { setChoiceIndex(index); void chooseOption(index); }}
            onWheel=${(delta) => setChoiceIndex(Math.max(0, Math.min(choices.length - 1, choiceIndex + delta * 3)))}>
            ${`${choiceIndex === index ? '› ' : '  '}${label}${active ? '（当前）' : ''}`}
          </${Selectable}>`;
        }) : html`<${Text} dimColor>暂无可选项</${Text}>`}
        ${itemDataLoading ? html`<${Text} dimColor>物品数据未加载，登录后可选择</${Text}>` : null}
        ${choices.length > choiceCapacity ? html`<${Text} dimColor>${`选项 ${choiceStart + 1}-${choiceEnd} / ${choices.length}`}</${Text}>` : null}
      </${React.Fragment}>` : null}
      ${mode === 'input' ? html`<${React.Fragment}>
        <${Text} wrap="truncate-end">${field?.label || '字段'}${field?.min != null || field?.max != null
          ? `（${field.min ?? '不限'}–${field.max ?? '不限'}${field.unit ? ` ${field.unit}` : ''}）` : ''}</${Text}>
        <${Selectable} zone=${ZONE} width=${columns - 4} selected dimColor=${dimmed}>
          ${truncateDisplay(`${editDraft ?? ''}▏`, columns - 6)}
        </${Selectable}>
        ${field?.type === 'text' ? html`<${Text} dimColor>可粘贴文本</${Text}>` : null}
      </${React.Fragment}>` : null}
      ${mode === 'rules' && rules.length ? html`<${Selectable} zone=${ZONE} width=${columns - 4}
        dimColor=${busy} hint="删除当前规则" onClick=${() => { void deleteRule(selectedRule); }}>
        删除所选规则
      </${Selectable}>` : null}
      <${Text} color=${/失败|请输入|只接受|必须|不能|请选择|需要/u.test(status) ? 'yellow' : undefined}
        wrap="truncate-end">${status || ' '}</${Text}>
      ${mode === 'input' ? html`<${Text} dimColor>Enter 保存　Esc 取消</${Text}>`
        : mode === 'choices' ? html`<${Text} dimColor>↑/↓ 选择　Enter 确认　Esc 返回</${Text}>`
          : mode === 'fields' ? html`<${Text} dimColor>${draftRule
            ? '↑/↓ 选择　Enter 编辑　s 保存规则　d 取消新规则　Esc 取消'
            : '↑/↓ 选择　Enter 编辑　d 删除规则　Esc 返回'}</${Text}>`
            : html`<${Text} dimColor>↑/↓ 选择　Enter 编辑　a 添加　d 删除　Esc 返回</${Text}>`}
    </${Box}>
  </${Panel}>`;
}

