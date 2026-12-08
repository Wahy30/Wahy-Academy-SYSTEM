import { expect,it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NameText } from '../ui/components';
import { newMapping } from '../../modules/imports/ui/mapping-model';
import { normalizeRow } from '../../modules/imports/ui/normalize';

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('renders a null name as a marker without inventing a stored name',()=>{
  expect(renderToStaticMarkup(<NameText>{null}</NameText>)).toContain('بدون اسم');
  expect(renderToStaticMarkup(<NameText>مُعَلِّم</NameText>)).toContain('مُعَلِّم');
});
it('requires an import family name and normalizes the preview with the same rule',()=>{
  const m={...newMapping('families',1),bindings:{parent_name:0}};
  expect(normalizeRow(m,['\u200b\u202e'],2).issues).toContainEqual({field:'parent_name',code:'invalid_value'});
  expect(normalizeRow(m,[null],2).issues).toContainEqual({field:'parent_name',code:'required'});
  expect(normalizeRow(m,['  Cafe\u0301\u200b  '],2).cells.parent_name).toBe('Café');
});

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
it('import preview rejects unpaired surrogates and keeps paired Unicode within the shared name limit',()=>{
  const m={...newMapping('families',1),bindings:{parent_name:0}};
  expect(normalizeRow(m,['Fake\uD800'],2).issues).toContainEqual({field:'parent_name',code:'invalid_value'});
  expect(normalizeRow(m,['😀'.repeat(60)],2).cells.parent_name).toBe('😀'.repeat(60));
  expect(normalizeRow(m,['😀'.repeat(60)+'A'],2).issues).toContainEqual({field:'parent_name',code:'invalid_value'});
});
