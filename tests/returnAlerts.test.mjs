import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getBookingReturnAlert } from '../src/utils/returnAlerts.ts';

const NOW_IST = Date.parse('2026-12-28T14:00:00+05:30');

describe('returnAlerts: getBookingReturnAlert', () => {
  it('flags overdue FULL_DAY booking (exclusive next-day endAt)', () => {
    // 2026-12-25..2026-12-26 inclusive -> exclusive endAt 2026-12-27T00:00:00+05:30
    const alert = getBookingReturnAlert(
      {
        status: 'IN_PROGRESS',
        rentalMode: 'FULL_DAY',
        endAt: '2026-12-27T00:00:00+05:30',
      },
      NOW_IST
    );
    assert.ok(alert);
    assert.equal(alert.severity, 'OVERDUE');
    assert.equal(alert.diffDays, -2);
    assert.equal(alert.label, 'Overdue by 2 days');
    assert.equal(alert.returnDate, '2026-12-26');
  });

  it('flags DUE_TODAY when inclusive last day is today in IST', () => {
    const alert = getBookingReturnAlert(
      {
        status: 'CONFIRMED',
        rentalMode: 'FULL_DAY',
        endAt: '2026-12-29T00:00:00+05:30',
      },
      NOW_IST
    );
    assert.ok(alert);
    assert.equal(alert.severity, 'DUE_TODAY');
    assert.equal(alert.label, 'Return due today');
  });

  it('flags DUE_SOON for tomorrow and in 2 days, ignores 3+ days out', () => {
    const tomorrow = getBookingReturnAlert(
      {
        status: 'APPROVED',
        rentalMode: 'FULL_DAY',
        endAt: '2026-12-30T00:00:00+05:30',
      },
      NOW_IST
    );
    assert.equal(tomorrow?.severity, 'DUE_SOON');
    assert.equal(tomorrow?.label, 'Return tomorrow');

    const inTwo = getBookingReturnAlert(
      {
        status: 'RETURN_PENDING',
        rentalMode: 'FULL_DAY',
        endAt: '2026-12-31T00:00:00+05:30',
      },
      NOW_IST
    );
    assert.equal(inTwo?.severity, 'DUE_SOON');
    assert.equal(inTwo?.label, 'Return in 2 days');

    const inThree = getBookingReturnAlert(
      {
        status: 'CONFIRMED',
        rentalMode: 'FULL_DAY',
        endAt: '2027-01-01T00:00:00+05:30',
      },
      NOW_IST
    );
    assert.equal(inThree, null);
  });

  it('flags TIMED booking as OVERDUE once exact endAt timestamp passes', () => {
    const alert = getBookingReturnAlert(
      {
        status: 'IN_PROGRESS',
        rentalMode: 'TIMED',
        endAt: '2026-12-28T13:30:00+05:30',
      },
      NOW_IST
    );
    assert.ok(alert);
    assert.equal(alert.severity, 'OVERDUE');
    assert.equal(alert.label, 'Return overdue');
  });

  it('ignores non-tracked statuses (pending approval, completed, cancelled, rejected)', () => {
    for (const status of [
      'PENDING_APPROVAL',
      'AWAITING_CUSTOMER_ACCEPTANCE',
      'COMPLETED',
      'REJECTED',
      'CANCELLED',
      'EXPIRED',
    ]) {
      const alert = getBookingReturnAlert(
        {
          status,
          rentalMode: 'FULL_DAY',
          endAt: '2026-12-27T00:00:00+05:30',
        },
        NOW_IST
      );
      assert.equal(alert, null, `Expected null alert for status ${status}`);
    }
  });
});
