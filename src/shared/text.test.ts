import { describe, expect, it } from 'vitest';
import { likeContains, searchNameKey, searchNameSql } from './text';

describe('searchNameKey', () => {
  it('unifies hamza, ta marbuta, alef maqsura and diacritics', () => {
    expect(searchNameKey('هالة')).toBe('هاله');
    expect(searchNameKey('هاله')).toBe('هاله');
    expect(searchNameKey('أحمد')).toBe('احمد');
    expect(searchNameKey('إبراهيم')).toBe('ابراهيم');
    expect(searchNameKey('آمنة')).toBe('امنه');
    expect(searchNameKey('مصطفى')).toBe('مصطفي');
    expect(searchNameKey('مسؤول')).toBe('مسوول');
    expect(searchNameKey('هَـالَة')).toBe('هاله');
  });
  it('collapses extra spaces and trims', () => {
    expect(searchNameKey('  عبد   الله ')).toBe('عبد الله');
  });
  it('escapes LIKE wildcards so a name search cannot widen itself', () => {
    expect(likeContains('50%_x')).toBe('%50\\%\\_x%');
    expect(likeContains('هال')).toBe('%هال%');
  });
  it('builds the same normalization for the SQL column side', () => {
    const sql = searchNameSql('name');
    expect(sql.startsWith('TRIM(REPLACE(')).toBe(true);
    expect(sql).toContain('LOWER(COALESCE(name,\'\'))');
    expect(sql).toContain("REPLACE(");
  });
});
