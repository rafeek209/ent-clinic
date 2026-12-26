import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as image;
import 'package:nurse/clinic_ui.dart';
import 'package:nurse/l10n/generated/clinic_localizations.dart';
import 'package:nurse/models.dart';
import 'package:nurse/visit_photo_gallery.dart';

void main() {
  testWidgets(
    'Arabic staff screens are right to left and preserve stored names',
    (tester) async {
      const name = 'Mona أحمد';
      late BuildContext screen;
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('ar'),
          localizationsDelegates: ClinicLocalizations.localizationsDelegates,
          supportedLocales: ClinicLocalizations.supportedLocales,
          theme: clinicTheme(Brightness.light),
          darkTheme: clinicTheme(Brightness.dark),
          themeMode: ThemeMode.dark,
          home: Builder(
            builder: (context) {
              screen = context;
              return Scaffold(
                appBar: AppBar(title: Text(context.text.patientVisits)),
                body: const Text(name),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(Directionality.of(screen), TextDirection.rtl);
      expect(Theme.of(screen).brightness, Brightness.dark);
      expect(Theme.of(screen).scaffoldBackgroundColor, const Color(0xff121214));
      expect(find.text('زيارات المريض'), findsOneWidget);
      expect(find.text(name), findsOneWidget);
      expect(screen.text.appName, 'Fady Clinic');
      expect(screen.text.visitRecorded, isEmpty);
      expect(screen.text.uploadedPhoto, 'تم الرفع');
      expect(screen.text.pendingPhoto, 'بانتظار الرفع');
    },
  );

  testWidgets('a visit photo opens the Arabic full-screen viewer', (
    tester,
  ) async {
    final photo = QueuedPhoto(
      'test-photo',
      image.encodePng(image.Image(width: 2, height: 2)),
    );
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('ar'),
        localizationsDelegates: ClinicLocalizations.localizationsDelegates,
        supportedLocales: ClinicLocalizations.supportedLocales,
        home: Scaffold(body: PrescriptionThumbnail(photo: photo)),
      ),
    );

    await tester.tap(find.byType(PrescriptionThumbnail));
    await tester.pumpAndSettle();

    expect(find.text('El Roshetta'), findsOneWidget);
    expect(find.byType(InteractiveViewer), findsOneWidget);
  });
}
