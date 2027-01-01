import { ADMIN_NAV, mayOpen, visibleNav } from '../web/adminNav';
import { IDLE_LIMIT_MS, isIdle } from '../web/idleSession';
import { hasPermission, type PermissionKey } from '../constants/permissions';
import { auditChanges, auditTarget } from '../utils/auditEntry';
import { searchTerm } from '../utils/searchTerm';
import { csvCell, parseCsv } from '../utils/csv';

const person = (...perms: PermissionKey[]) => (p: PermissionKey) => hasPermission(perms, p);

describe('admin pages on the computer', () => {
  test('a full admin sees and opens everything', () => {
    const can = person('full_admin_access');
    expect(visibleNav(can)).toEqual(ADMIN_NAV);
    expect(mayOpen('/admin-order-detail', can)).toBe(true);
  });

  test('a support agent gets the support inbox only, also by typing an address', () => {
    const can = person('support_management', 'dashboard_access');
    expect(visibleNav(can).flatMap((g) => g.items.map((i) => i.path))).toEqual(['/admin-support']);
    expect(mayOpen('/admin-support', can)).toBe(true);
    expect(mayOpen('/admin-team', can)).toBe(false);
    expect(mayOpen('/admin', can)).toBe(false);
    expect(mayOpen('/something-new', can)).toBe(false);
  });
});

describe('idle sign-out', () => {
  const now = 1_800_000_000_000;
  test('keeps a session in use and ends one left alone', () => {
    expect(isIdle(String(now - IDLE_LIMIT_MS + 1), now)).toBe(false);
    expect(isIdle(String(now - IDLE_LIMIT_MS - 1), now)).toBe(true);
  });
  test('ends a session whose last use is unknown', () => {
    expect(isIdle(null, now)).toBe(true);
    expect(isIdle('abc', now)).toBe(true);
  });
});

test('search text cannot add conditions to the filter', () => {
  expect(searchTerm('x%,is_admin.eq.true')).toBe('x is_admin.eq.true');
  expect(searchTerm(' iPhone (13) ')).toBe('iPhone 13');
  expect(searchTerm('a@b.com')).toBe('a@b.com');
});

test('exported names never run as Excel formulas', () => {
  expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
  expect(csvCell('+966500000000')).toBe("'+966500000000");
  expect(csvCell(-25.5)).toBe('-25.5');
  expect(csvCell('أحمد, محمد')).toBe('"أحمد, محمد"');
  expect(parseCsv(csvCell('a "b"\nc'))).toEqual([['a "b"\nc']]);
});

test('the change log names the table and shows old and new values', () => {
  const details = { label: 'SAVE10', changed: { is_active: [true, false], max_discount: [null, 50] } };
  expect(auditTarget({ target_type: 'discount_codes', details }, false)).toBe('Discount codes (SAVE10)');
  expect(auditTarget({ target_type: 'user', details: {} }, true)).toBe('');
  expect(auditChanges(details, false)).toEqual(['Active: yes → no', 'Max discount: — → 50']);
  expect(auditChanges(details, true)[0]).toBe('مفعّل: من \u2068نعم\u2069 إلى \u2068لا\u2069');
  expect(auditChanges(null, true)).toEqual([]);
});
