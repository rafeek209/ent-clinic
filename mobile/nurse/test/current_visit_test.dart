import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nurse/clinic_api.dart';
import 'package:nurse/l10n/generated/clinic_localizations.dart';
import 'package:nurse/models.dart';
import 'package:nurse/nurse_session.dart';
import 'package:nurse/offline_store.dart';
import 'package:nurse/visit_screens.dart';

class _Account implements User {
  @override
  String get uid => 'test-nurse';
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Api implements ClinicApi {
  @override
  Stream<List<VisitEntry>> watchVisits(String patient, String date) {
    expect(date, clinicDay());
    return Stream.value([]);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Store implements OfflineStore {
  @override
  Future<List<VisitEntry>?> history(String uid, String patient) async => [
    const VisitEntry('prior', '2019-01-01', '', 'regular'),
  ];

  @override
  Future<void> saveHistory(
    String uid,
    String patient,
    List<VisitEntry> visits,
  ) async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Session extends ChangeNotifier implements NurseSession {
  @override
  final User account = _Account();
  @override
  final api = _Api();
  @override
  final store = _Store();
  @override
  bool get approved => true;
  @override
  bool get online => true;
  @override
  List<VisitJob> get pending => [];
  @override
  List<VisitEntry> withPendingVisits(String patient, List<VisitEntry> saved) =>
      saved;

  String? savedKind;
  int? imageCount;
  @override
  Future<void> queue({
    PatientEntry? patient,
    Json? newPatient,
    String? existingVisit,
    bool resolveVisitByDate = false,
    List<QueuedPhoto> photos = const [],
    String requestedKind = 'regular',
    required String date,
  }) async {
    expect(date, clinicDay());
    expect(existingVisit, isNull);
    savedKind = requestedKind;
    imageCount = photos.length;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets(
    'a re-examination saves without a photo and past visits are hidden',
    (tester) async {
      final session = _Session();
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('ar'),
          localizationsDelegates: ClinicLocalizations.localizationsDelegates,
          supportedLocales: ClinicLocalizations.supportedLocales,
          home: VisitPage(
            session: session,
            patient: PatientEntry(
              id: 'test',
              name: 'Test',
              lastVisit: '2019-01-01',
              reExam: ReExamWindow.open(clinicDay()),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(DropdownButton<String>), findsNothing);
      final text = ClinicLocalizations.of(
        tester.element(find.byType(VisitPage)),
      );
      await tester.tap(find.text(text.reexamVisit));
      await tester.pumpAndSettle();
      final submit = find.text(text.recordReexam);
      await tester.ensureVisible(submit);
      await tester.tap(submit);
      await tester.pumpAndSettle();
      expect(session.savedKind, 'free-reexam');
      expect(session.imageCount, 0);
      await tester.pumpWidget(const SizedBox());
      session.dispose();
    },
  );
}
