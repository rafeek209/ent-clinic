import 'package:flutter_test/flutter_test.dart';
import 'package:nurse/app_update.dart';
import 'package:nurse/models.dart';

void main() {
  test('patient ages advance by completed clinic months', () {
    final teen = {'age': 17, 'ageRecordedOn': '2026-05-18'};
    expect(currentAge(teen, '2027-05-17'), (years: 17, months: 11));
    expect(currentAge(teen, '2027-05-18'), (years: 18, months: 0));
    final baby = {'age': 0, 'ageMonths': 11, 'ageRecordedOn': '2028-01-31'};
    expect(currentAge(baby, '2028-02-28'), (years: 0, months: 11));
    expect(currentAge(baby, '2028-02-29'), (years: 1, months: 0));
    expect(currentAge(baby, '2028-03-30'), (years: 1, months: 0));
    expect(currentAge(baby, '2028-03-31'), (years: 1, months: 1));
  });

  test('age accepts infant months and mixed ages, including Arabic digits', () {
    expect(validateAgePart('', '٥', 130), isTrue);
    expect(validateAgePart('٥', '', 11), isTrue);
    expect(validateAgePart('1', '4', 130), isTrue);
    expect(validateAgePart('٤', '١', 11), isTrue);
    expect(validateAgePart('12', '1', 11), isFalse);
    expect(validateAgePart('-1', '', 11), isFalse);
    expect(validateAgePart('', '', 130), isFalse);
  });

  test('the clinic day rolls over at Cairo midnight in summer and winter', () {
    expect(clinicDay(DateTime.utc(2026, 7, 4, 21)), '2026-07-05');
    expect(clinicDay(DateTime.utc(2026, 12, 4, 21, 59)), '2026-12-04');
    expect(clinicDay(DateTime.utc(2026, 12, 4, 22)), '2026-12-05');
  });

  test('a new visit opens the same 30-day window as the clinic website', () {
    final first = applyVisitPolicy(
      null,
      const PolicyEvent('a', '2026-12-01', '2026-12-01T10:00:00.000Z'),
    );
    expect(first.kind, 'regular');
    expect(first.window.expiresOn, '2026-12-31');
    final free = applyVisitPolicy(
      first.window,
      const PolicyEvent('b', '2026-12-31', '2026-12-31T10:00:00.000Z'),
    );
    expect(free.kind, 'free-reexam');
    expect(free.window.used, isTrue);
    expect(
      applyVisitPolicy(
        free.window,
        const PolicyEvent('c', '2026-12-31', '2026-12-31T19:00:00.000Z'),
      ).kind,
      'regular',
    );
    expect(
      applyVisitPolicy(
        free.window,
        const PolicyEvent('d', '2027-01-01', '2027-01-01T10:00:00.000Z'),
      ).window.expiresOn,
      '2027-01-31',
    );
  });

  test(
    'delayed offline arrivals replay in order and respect doctor grants',
    () {
      final replay = replayVisitPolicy(null, [
        const PolicyEvent('late', '2026-12-03', '2026-12-03T09:00:00.000Z'),
        const PolicyEvent('a', '2026-12-01', '2026-12-01T09:00:00.000Z'),
        const PolicyEvent('b', '2026-12-04', '2026-12-04T09:00:00.000Z'),
        const PolicyEvent(
          'grant',
          '2026-12-06',
          '2026-12-06T09:00:00.000Z',
          grant: true,
        ),
        const PolicyEvent('c', '2026-12-06', '2026-12-06T09:01:00.000Z'),
      ]);
      expect(replay.kinds, {
        'a': 'regular',
        'late': 'free-reexam',
        'b': 'regular',
        'c': 'free-reexam',
      });
      expect(replay.latest.id, 'c');
    },
  );

  test(
    'username aliases and offline name and phone search match the clinic',
    () {
      expect(staffEmail('  NurseA '), 'nursea@staff.ent-clinic.invalid');
      expect(staffEmail(' ١٢۳ '), '123@staff.ent-clinic.invalid');
      expect(staffEmail('someone@example.com'), isNull);
      final patient = PatientEntry.read('a', {
        'fullName': 'أحمد محمود',
        'phones': [],
        'phone': '555-0123',
        'address': 'الأقصر الجديدة',
        'lastVisitDate': '2026-12-01',
      });
      expect(findPatients([patient], 'احم'), [patient]);
      expect(findPatients([patient], 'الاقصر'), [patient]);
      expect(findPatients([patient], 'احمد الاقصر'), [patient]);
      expect(findPatients([patient], '٥٥۵۰١٢٣'), isEmpty);
      expect(PatientEntry.read('a', patient.json).name, patient.name);
    },
  );

  test('a new complaint preserves the available re-examination', () {
    final before = ReExamWindow.open('2026-12-01');
    final regular = applyVisitPolicy(
      before,
      const PolicyEvent('a', '2026-12-07', '', requestedKind: 'regular'),
    );
    expect(regular.kind, 'regular');
    expect(regular.window.used, isFalse);
    final next = applyVisitPolicy(
      regular.window,
      const PolicyEvent('b', '2026-12-10', '', requestedKind: 'free-reexam'),
    );
    expect(next.kind, 'free-reexam');
    expect(next.window.used, isTrue);
  });

  test('visit selection keeps the same patient visit on the selected day', () {
    const earlier = VisitEntry('earlier', '2026-12-01', '', 'regular');
    const today = VisitEntry('today', '2026-12-26', '', 'free-reexam');
    expect(visitForDay([earlier, today], today.date), today);
    expect(visitForDay([earlier, today], '2026-12-27'), isNull);
  });

  test('native release versions are compared numerically', () {
    expect(NurseRelease.compareVersions('2.10.0', '2.9.9'), greaterThan(0));
    expect(NurseRelease.compareVersions('2.0.0', '2.0.0'), 0);
  });
}
